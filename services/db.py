import importlib.util
import json
import time
import uuid
from functools import lru_cache
from pathlib import Path
from typing import Any

from sqlalchemy import (
    Column,
    Float,
    Index,
    Integer,
    LargeBinary,
    String,
    Text,
    create_engine,
    delete,
    event,
    func,
    select,
    update,
)
from sqlalchemy.engine import Engine
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import DeclarativeBase, Session

import services.logger as log
import services.util as u
from services import config, db_migrations
from services.db_migrations import MigrationStep

logger = log.get_logger("db")

_MESSAGE_MAPPING_CLEANUP_INTERVAL = 3600


class _Base(DeclarativeBase):
    pass


class MessageMapping(_Base):
    __tablename__ = "message_mappings"
    bridge_id = Column(String, nullable=False)
    instance_id = Column(String, primary_key=True)
    channel_id = Column(String, nullable=False)
    platform_msg_id = Column(String, primary_key=True)
    created_at = Column(Integer, nullable=False, default=lambda: int(time.time()))


Index("idx_bridge_id", MessageMapping.bridge_id)
Index("idx_message_mappings_created_at", MessageMapping.created_at)


class UserMapping(_Base):
    __tablename__ = "user_mappings"
    instance_id = Column(String, primary_key=True)
    platform_user_id = Column(String, primary_key=True)
    display_name = Column(String, nullable=False)
    avatar_url = Column(String, nullable=True)
    qid = Column(String, nullable=True)


class BindingCode(_Base):
    __tablename__ = "binding_codes"
    code = Column(String, primary_key=True)
    instance_id = Column(String, nullable=False)
    platform_user_id = Column(String, nullable=False)
    expires_at = Column(Integer, nullable=False)


class UserBinding(_Base):
    __tablename__ = "user_bindings"
    global_user_id = Column(String, nullable=False)
    instance_id = Column(String, primary_key=True)
    platform_user_id = Column(String, primary_key=True)


Index("idx_global_user", UserBinding.global_user_id)


class MentionNotifyPreference(_Base):
    __tablename__ = "mention_notify_prefs"
    global_user_id = Column(String, primary_key=True)
    mode = Column(String, default="all")
    platforms = Column(Text, nullable=True)


class ForwardPage(_Base):
    __tablename__ = "forward_pages"

    page_id = Column(String, primary_key=True)
    instance_id = Column(String, nullable=False)
    html_content = Column(Text, nullable=False)
    created_at = Column(Integer, nullable=False)
    expires_at = Column(Integer, nullable=False)
    destroyed_at = Column(Integer, nullable=True)


Index("idx_forward_pages_instance_id", ForwardPage.instance_id)
Index("idx_forward_pages_expires_at", ForwardPage.expires_at)


class ForwardAsset(_Base):
    __tablename__ = "forward_assets"

    asset_id = Column(String, primary_key=True)
    page_id = Column(String, nullable=False)
    instance_id = Column(String, nullable=False)
    mime = Column(String, nullable=False)
    data = Column(LargeBinary, nullable=False)
    created_at = Column(Integer, nullable=False)
    expires_at = Column(Integer, nullable=True)


Index("idx_forward_assets_page_id", ForwardAsset.page_id)
Index("idx_forward_assets_expires_at", ForwardAsset.expires_at)


class MetricsCounter(_Base):
    __tablename__ = "metrics_counters"

    name = Column(String, primary_key=True)
    labels = Column(String, primary_key=True)
    value = Column(Float, nullable=False, default=0.0)
    updated_at = Column(Integer, nullable=False, default=0)


def _normalize_postgres_url(url: str) -> str:
    """Pin bare ``postgresql://`` URLs to the psycopg2 driver.

    SQLAlchemy 2.1 changed the default DBAPI for the ``postgresql://`` dialect
    from psycopg2 to psycopg (v3). This project ships ``psycopg2-binary`` only,
    so a bare URL would fail at startup with ``ModuleNotFoundError: psycopg``.
    Normalizing here keeps existing configs working unchanged.

    A URL that already names a driver (``postgresql+psycopg2://``,
    ``postgresql+asyncpg://``, ...) is returned untouched.
    """
    if not url.startswith("postgresql://"):
        return url
    normalized = "postgresql+psycopg2://" + url[len("postgresql://") :]
    logger.debug(f"Normalized postgresql URL to psycopg2 driver: {normalized}")
    return normalized


class MessageDB:
    """Handles mapping of message IDs between different platforms."""

    _SCHEMA_VERSION = max(
        (step.to_version for step in db_migrations.get_migrations()), default=0
    )

    @classmethod
    def _compute_target_version(cls) -> int:
        return max(
            (int(step.to_version) for step in cls._load_migration_steps()),
            default=int(cls._SCHEMA_VERSION),
        )

    @classmethod
    def target_db_version(cls) -> int:
        return cls._compute_target_version()

    def __init__(self, engine: Engine | None = None):
        """Initialize the database handler.

        Args:
            engine: Optional SQLAlchemy engine. If not provided, will be created from config.
        """
        self._engine = engine or self._create_engine_from_config()
        # Create the base ORM schema BEFORE running incremental migrations.
        # Tables like `user_mappings` are defined only by the ORM models, and
        # migrations (e.g. 3->4 `ALTER TABLE user_mappings ...`) assume they
        # already exist. Running migrations first would fail on a fresh or
        # partially-initialized database.
        _Base.metadata.create_all(self._engine)
        self._run_migrations(self._engine)
        self.purge_expired_mappings()
        self._last_mapping_cleanup_at = int(time.time())

    @staticmethod
    def _create_engine_from_config() -> Engine:
        """Create a SQLAlchemy engine from the global configuration.

        Returns:
            SQLAlchemy Engine instance configured according to database settings.
        """
        db_config: dict = config.get("database", {})
        # Relative SQLite paths are resolved under data/ by the logic below.
        # Use sqlite:///data.db as default to avoid data/data.db.
        url = db_config.get("url", "sqlite:///data.db")
        url = _normalize_postgres_url(url)

        sqlite_db_path: Path | None = None
        # Handle SQLite relative paths
        if url.startswith("sqlite:///") and not url.startswith("sqlite:////"):
            # Convert relative path to absolute path under the data directory
            db_path = url.replace("sqlite:///", "")
            if not Path(db_path).is_absolute():
                data_path = Path(u.get_data_path())
                db_path = data_path / db_path
                db_path.parent.mkdir(parents=True, exist_ok=True)
                url = f"sqlite:///{db_path}"
            sqlite_db_path = Path(db_path)

            legacy_path = Path(u.get_data_path()) / "messages.db"
            if (
                sqlite_db_path.name == "data.db"
                and legacy_path.is_file()
                and not sqlite_db_path.exists()
            ):
                try:
                    legacy_path.replace(sqlite_db_path)
                    logger.info(
                        f"Migrated legacy database file {legacy_path.name} -> {sqlite_db_path.name}"
                    )
                except OSError as exc:
                    logger.warning(
                        f"Failed to rename legacy database file {legacy_path} to {sqlite_db_path}: {exc}"
                    )

        # Build engine kwargs from config
        engine_kwargs = {"echo": db_config.get("echo", False)}

        # SQLite-specific settings
        if url.startswith("sqlite:///"):
            engine_kwargs["connect_args"] = {
                "check_same_thread": False,
                "timeout": 30,
            }

        # PostgreSQL-specific settings
        if url.startswith("postgresql"):
            pg_connect_args = {}
            sslmode = db_config.get("sslmode")
            if sslmode:
                pg_connect_args["sslmode"] = sslmode
            connect_timeout = db_config.get("connect_timeout")
            if connect_timeout is not None:
                pg_connect_args["connect_timeout"] = int(connect_timeout)
            app_name = db_config.get("application_name")
            if app_name:
                pg_connect_args["application_name"] = app_name
            if pg_connect_args:
                engine_kwargs["connect_args"] = pg_connect_args

        # Pool settings for non-SQLite databases
        if not url.startswith("sqlite"):
            if "pool_size" in db_config:
                engine_kwargs["pool_size"] = db_config["pool_size"]
            if "max_overflow" in db_config:
                engine_kwargs["max_overflow"] = db_config["max_overflow"]
            if "pool_recycle" in db_config:
                engine_kwargs["pool_recycle"] = db_config["pool_recycle"]

        logger.info(f"Initializing database engine: {url.split('://')[0]}")
        engine = create_engine(url, **engine_kwargs)

        if url.startswith("sqlite:///"):

            @event.listens_for(engine, "connect")
            def _set_sqlite_pragmas(dbapi_connection, connection_record):
                cursor = dbapi_connection.cursor()
                cursor.execute("PRAGMA journal_mode=WAL")
                cursor.execute("PRAGMA busy_timeout=30000")
                cursor.close()

        return engine

    @staticmethod
    def _schema_version_path() -> Path:
        return Path(u.get_data_path()) / "meta.yaml"

    @staticmethod
    def _coerce_db_version(raw: Any) -> int:
        try:
            value = int(raw)
        except (TypeError, ValueError):
            return 0
        return max(value, 0)

    @classmethod
    def _read_schema_version(cls) -> int:
        path = cls._schema_version_path()
        if not path.is_file():
            return 0

        try:
            import yaml

            with open(path, "r", encoding="utf-8") as f:
                data = yaml.safe_load(f) or {}
        except Exception as exc:
            logger.warning(f"Failed to read schema meta {path}: {exc}")
            return 0

        return cls._coerce_db_version(data.get("db_version", 0))

    @classmethod
    def _write_schema_version(cls, version: int) -> None:
        path = cls._schema_version_path()
        path.parent.mkdir(parents=True, exist_ok=True)
        try:
            import yaml

            with open(path, "w", encoding="utf-8") as f:
                yaml.safe_dump({"db_version": int(version)}, f, sort_keys=False)
        except Exception as exc:
            logger.error(f"Failed to write schema meta {path}: {exc}")

    @staticmethod
    @lru_cache(maxsize=1)
    def _load_migration_steps() -> tuple[MigrationStep, ...]:
        steps = db_migrations.get_migrations()
        logger.debug(f"Loaded {len(steps)} migration step(s) from registry")
        return steps

    @classmethod
    def _run_migrations(cls, engine: Engine) -> None:
        current_version = cls._read_schema_version()
        target_version = cls._compute_target_version()
        migration_flag = False
        logger.info(
            f"Database schema migration check: current={current_version}, target={target_version}"
        )

        if current_version > target_version:
            logger.warning(
                "Current database schema is newer than target; skipping downgrade "
                f"(current={current_version}, target={target_version})"
            )

        for step in cls._load_migration_steps():
            to_version = getattr(step, "to_version", None)
            if to_version is None:
                logger.debug(f"Skipping malformed migration step: {step!r}")
                continue

            if int(to_version) > target_version:
                logger.debug(
                    f"Skipping migration {step.name}: target capped at {target_version}"
                )
                continue

            if current_version >= int(to_version):
                # logger.debug(
                #     f"Skipping migration {step.name}: already at {current_version}"
                # )
                continue

            from_version = getattr(step, "from_version", None)
            if from_version is None or current_version < int(from_version):
                logger.debug(
                    f"Skipping migration {step.name}: current={current_version} < from={from_version}"
                )
                continue

            file_path = getattr(step, "file_path", None)
            if not file_path:
                raise FileNotFoundError(
                    f"Missing migration module for {getattr(step, 'name', 'unknown')}"
                )

            logger.info(
                f"Applying migration {int(step.from_version)} -> {int(step.to_version)} ({step.name})"
            )
            logger.debug(f"Migration file={file_path}, dialect={engine.dialect.name}")

            migration_name = (
                f"nextbridge_migration_{step.from_version}_{step.to_version}"
            )
            spec = importlib.util.spec_from_file_location(migration_name, file_path)
            if spec is None or spec.loader is None:
                raise ImportError(f"Failed to load migration spec from {file_path}")
            migration_module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(migration_module)
            upgrade = getattr(migration_module, "upgrade", None)
            if not callable(upgrade):
                raise AttributeError(f"Migration module {file_path} has no upgrade()")

            with engine.begin() as conn:
                upgrade(conn, dialect_name=engine.dialect.name)

            cls._write_schema_version(int(step.to_version))
            logger.info(
                f"Migration {step.name} applied successfully, db_version={int(step.to_version)}"
            )

            migration_flag = True
            current_version = int(to_version)

        if migration_flag:
            logger.info(
                f"Database schema migration completed: db_version={current_version}"
            )

    def _session(self) -> Session:
        return Session(self._engine)

    def _normalize_channel_id(self, channel_id) -> str:
        """Serialize channel identifiers into a stable canonical string.

        Notes:
        - Dict/list values are recursively normalized with scalar values cast to str,
          so int/str mismatches do not break lookups.
        - Known transport-only keys such as webhook_url are dropped because they are
          not part of a channel address and are absent in inbound events.
        """

        def _normalize_value(value):
            if isinstance(value, dict):
                normalized_obj = {}
                for k in sorted(value.keys()):
                    if k in ("webhook_url", "msg"):
                        continue
                    normalized_obj[str(k)] = _normalize_value(value[k])
                return normalized_obj
            if isinstance(value, list):
                return [_normalize_value(v) for v in value]
            return str(value)

        if channel_id is None:
            return ""

        if isinstance(channel_id, (dict, list)):
            return json.dumps(
                _normalize_value(channel_id),
                ensure_ascii=True,
                sort_keys=True,
                separators=(",", ":"),
            )

        return str(channel_id)

    # ------------------------------------------------------------------
    # Binding codes
    # ------------------------------------------------------------------

    def create_binding_code(
        self, code: str, instance_id: str, platform_user_id: str, ttl: int = 300
    ):
        """Create a temporary binding code."""
        expires_at = int(time.time()) + ttl
        with self._session() as s:
            s.merge(
                BindingCode(
                    code=code,
                    instance_id=instance_id,
                    platform_user_id=platform_user_id,
                    expires_at=expires_at,
                )
            )
            s.commit()

    def consume_binding_code(
        self, code: str, target_instance: str, target_user_id: str
    ) -> bool:
        """Verify and consume a binding code, creating a permanent link."""
        now = int(time.time())
        with self._session() as s:
            # Atomically consume the code (delete + return) so two concurrent
            # confirmations can't both succeed on the same code.
            consumed = (
                s.execute(
                    delete(BindingCode)
                    .where(BindingCode.code == code, BindingCode.expires_at > now)
                    .returning(BindingCode.instance_id, BindingCode.platform_user_id)
                )
            ).first()
            if consumed is None:
                return False

            src_inst = consumed.instance_id
            src_uid = consumed.platform_user_id

            # Deterministically resolve the target group: prefer the source's
            # existing group, then the target's, then a fresh id.
            src_binding = s.execute(
                select(UserBinding).where(
                    UserBinding.instance_id == src_inst,
                    UserBinding.platform_user_id == src_uid,
                )
            ).scalar_one_or_none()
            tgt_binding = s.execute(
                select(UserBinding).where(
                    UserBinding.instance_id == target_instance,
                    UserBinding.platform_user_id == target_user_id,
                )
            ).scalar_one_or_none()

            if (
                src_binding is not None
                and tgt_binding is not None
                and src_binding.global_user_id != tgt_binding.global_user_id
            ):
                logger.warning(
                    f"consume_binding_code: merging distinct groups "
                    f"{src_binding.global_user_id} and {tgt_binding.global_user_id}; "
                    f"keeping {src_binding.global_user_id}"
                )

            global_id = (
                src_binding.global_user_id
                if src_binding is not None
                else (
                    tgt_binding.global_user_id
                    if tgt_binding is not None
                    else str(uuid.uuid4())
                )
            )

            s.merge(
                UserBinding(
                    global_user_id=global_id,
                    instance_id=src_inst,
                    platform_user_id=src_uid,
                )
            )
            s.merge(
                UserBinding(
                    global_user_id=global_id,
                    instance_id=target_instance,
                    platform_user_id=target_user_id,
                )
            )
            s.commit()
        return True

    # ------------------------------------------------------------------
    # User bindings
    # ------------------------------------------------------------------

    def get_bound_user_id(
        self, source_instance: str, source_user_id: str, target_instance: str
    ) -> str | None:
        """Find the target user ID explicitly bound to a source user ID."""
        with self._session() as s:
            b1 = UserBinding.__table__.alias("b1")
            b2 = UserBinding.__table__.alias("b2")
            stmt = (
                select(b2.c.platform_user_id)
                .select_from(b1.join(b2, b1.c.global_user_id == b2.c.global_user_id))
                .where(
                    b1.c.instance_id == source_instance,
                    b1.c.platform_user_id == source_user_id,
                    b2.c.instance_id == target_instance,
                )
            )
            return s.execute(stmt).scalar_one_or_none()

    def add_user_binding(self, source: tuple[str, str], target: tuple[str, str]) -> str:
        """Link two accounts, appending to an existing group when unambiguous."""
        if source[0] == target[0]:
            raise ValueError("Select two different instances")
        with self._session() as session:
            if self._engine.dialect.name == "sqlite":
                session.connection().exec_driver_sql("BEGIN IMMEDIATE")
            existing = [
                row
                for key in sorted((source, target))
                if (row := session.get(UserBinding, key, with_for_update=True))
                is not None
            ]
            if len(existing) == 2:
                if existing[0].global_user_id == existing[1].global_user_id:
                    raise ValueError("Accounts are already linked to each other")
                raise ValueError("Both accounts are already linked to other groups")
            global_id = (
                str(existing[0].global_user_id) if existing else str(uuid.uuid4())
            )
            if existing:
                occupied = session.scalars(
                    select(UserBinding).where(
                        UserBinding.global_user_id == global_id,
                        UserBinding.instance_id.in_([source[0], target[0]]),
                    )
                ).all()
                if len(occupied) > 1:
                    raise ValueError(
                        "The group already has an account on that instance"
                    )
            for instance, user in (source, target):
                if existing and existing[0].instance_id == instance:
                    continue
                session.add(
                    UserBinding(
                        global_user_id=global_id,
                        instance_id=instance,
                        platform_user_id=user,
                    )
                )
            try:
                session.commit()
            except IntegrityError as exc:
                raise ValueError("Account already bound") from exc
            return global_id

    def remove_user_binding(
        self,
        instance_id: str,
        platform_user_id: str,
        target_instance_id: str | None = None,
    ) -> bool:
        """Remove bindings. If target_instance_id is set, only remove that one. Otherwise remove all."""
        with self._session() as s:
            row = s.execute(
                select(UserBinding.global_user_id).where(
                    UserBinding.instance_id == instance_id,
                    UserBinding.platform_user_id == platform_user_id,
                )
            ).scalar_one_or_none()
            if row is None:
                return False

            global_id: str = row
            if target_instance_id:
                stmt = delete(UserBinding).where(
                    UserBinding.global_user_id == global_id,
                    UserBinding.instance_id == target_instance_id,
                )
                if target_instance_id == instance_id:
                    stmt = stmt.where(UserBinding.platform_user_id == platform_user_id)
                s.execute(stmt)
            else:
                s.execute(
                    delete(UserBinding).where(UserBinding.global_user_id == global_id)
                )
            s.commit()
        return True

    def get_global_user_id(self, instance_id: str, platform_user_id: str) -> str | None:
        with self._session() as s:
            return s.execute(
                select(UserBinding.global_user_id).where(
                    UserBinding.instance_id == instance_id,
                    UserBinding.platform_user_id == platform_user_id,
                )
            ).scalar_one_or_none()

    def get_mention_notify_pref(
        self, global_user_id: str
    ) -> tuple[str, str | None] | None:
        with self._session() as s:
            row = s.execute(
                select(
                    MentionNotifyPreference.mode,
                    MentionNotifyPreference.platforms,
                ).where(MentionNotifyPreference.global_user_id == global_user_id)
            ).one_or_none()
            if row is None:
                return None
            return (row[0], row[1])

    def set_mention_notify_pref(
        self,
        global_user_id: str,
        mode: str,
        platforms: str | None = None,
    ) -> None:
        with self._session() as s:
            s.merge(
                MentionNotifyPreference(
                    global_user_id=global_user_id,
                    mode=mode,
                    platforms=platforms,
                )
            )
            s.commit()

    def get_all_bindings(
        self, instance_id: str, platform_user_id: str
    ) -> list[tuple[str, str]]:
        """Return all (instance_id, platform_user_id) linked to this account."""
        with self._session() as s:
            global_id = s.execute(
                select(UserBinding.global_user_id).where(
                    UserBinding.instance_id == instance_id,
                    UserBinding.platform_user_id == platform_user_id,
                )
            ).scalar_one_or_none()
            if global_id is None:
                return []

            rows = s.execute(
                select(UserBinding.instance_id, UserBinding.platform_user_id).where(
                    UserBinding.global_user_id == global_id
                )
            ).all()
            return [(r[0], r[1]) for r in rows]

    def list_binding_groups(
        self,
        instance_id: str | None = None,
        platform_user_id: str | None = None,
    ) -> list[dict[str, Any]]:
        """Return binding groups, optionally filtered to one account."""
        with self._session() as s:
            rows = s.execute(
                select(
                    UserBinding.global_user_id,
                    UserBinding.instance_id,
                    UserBinding.platform_user_id,
                )
            ).all()

        groups: dict[str, list[dict[str, str]]] = {}
        for global_user_id, bound_instance_id, bound_platform_user_id in rows:
            groups.setdefault(global_user_id, []).append(
                {
                    "instance_id": bound_instance_id,
                    "platform_user_id": bound_platform_user_id,
                }
            )

        result: list[dict[str, Any]] = []
        for global_user_id, members in groups.items():
            if instance_id is not None and platform_user_id is not None:
                if not any(
                    member["instance_id"] == instance_id
                    and member["platform_user_id"] == platform_user_id
                    for member in members
                ):
                    continue

            result.append(
                {
                    "global_user_id": global_user_id,
                    "members": members,
                }
            )

        return result

    # ------------------------------------------------------------------
    # User mappings
    # ------------------------------------------------------------------

    def save_user(
        self,
        instance_id: str,
        platform_user_id: str,
        display_name: str,
        avatar_url: str | None = None,
        qid: str | None = None,
    ):
        """Store or update a user's display name, avatar, and optional QQ qid."""
        try:
            with self._session() as s:
                user = s.get(
                    UserMapping,
                    {"instance_id": instance_id, "platform_user_id": platform_user_id},
                )
                if user is None:
                    s.add(
                        UserMapping(
                            instance_id=instance_id,
                            platform_user_id=platform_user_id,
                            display_name=display_name,
                            avatar_url=avatar_url,
                            qid=qid,
                        )
                    )
                else:
                    values: dict[str, str] = {"display_name": display_name}
                    if avatar_url is not None:
                        values["avatar_url"] = avatar_url
                    if qid is not None:
                        values["qid"] = qid
                    s.execute(
                        update(UserMapping)
                        .where(
                            UserMapping.instance_id == instance_id,
                            UserMapping.platform_user_id == platform_user_id,
                        )
                        .values(**values)
                    )
                s.commit()
        except Exception as e:
            logger.error(f"Failed to save user mapping: {e}")

    def get_user_avatar(self, instance_id: str, platform_user_id: str) -> str | None:
        """Find a platform-specific avatar URL by their user ID."""
        with self._session() as s:
            return s.execute(
                select(UserMapping.avatar_url).where(
                    UserMapping.instance_id == instance_id,
                    UserMapping.platform_user_id == platform_user_id,
                )
            ).scalar_one_or_none()

    def save_user_qid(self, instance_id: str, platform_user_id: str, qid: str) -> None:
        """Persist a QQ qid without overwriting the current display name."""
        try:
            with self._session() as s:
                s.execute(
                    update(UserMapping)
                    .where(
                        UserMapping.instance_id == instance_id,
                        UserMapping.platform_user_id == platform_user_id,
                    )
                    .values(qid=qid)
                )
                s.commit()
        except Exception as e:
            logger.error(f"Failed to save user qid: {e}")

    def get_user_qid(self, instance_id: str, platform_user_id: str) -> str | None:
        """Find a persisted QQ qid by platform user ID."""
        with self._session() as s:
            return s.execute(
                select(UserMapping.qid).where(
                    UserMapping.instance_id == instance_id,
                    UserMapping.platform_user_id == platform_user_id,
                )
            ).scalar_one_or_none()

    def get_user_name(self, instance_id: str, platform_user_id: str) -> str | None:
        """Find a platform-specific display name by their user ID."""
        with self._session() as s:
            return s.execute(
                select(UserMapping.display_name).where(
                    UserMapping.instance_id == instance_id,
                    UserMapping.platform_user_id == platform_user_id,
                )
            ).scalar_one_or_none()

    def get_user_id_by_name(self, instance_id: str, display_name: str) -> str | None:
        """Find a platform-specific user ID by their display name on that instance."""
        with self._session() as s:
            exact = (
                s.execute(
                    select(UserMapping.platform_user_id).where(
                        UserMapping.instance_id == instance_id,
                        UserMapping.display_name == display_name,
                    )
                )
                .scalars()
                .first()
            )
            if exact:
                return exact

            # Fallback to case-insensitive matching for user-entered names such
            # as `/ping RhenCloud` vs stored `rhencloud`.
            return (
                s.execute(
                    select(UserMapping.platform_user_id).where(
                        UserMapping.instance_id == instance_id,
                        func.lower(UserMapping.display_name)
                        == func.lower(display_name),
                    )
                )
                .scalars()
                .first()
            )

    def get_mapped_user_id(
        self, source_instance: str, source_user_id: str, target_instance: str
    ) -> str | None:
        """Find the target user ID mapped from a source user ID via display name."""
        name = self.get_user_name(source_instance, source_user_id)
        if not name:
            return None
        return self.get_user_id_by_name(target_instance, name)

    # ------------------------------------------------------------------
    # Message mappings
    # ------------------------------------------------------------------

    def save_mapping(
        self, bridge_id: str, instance_id: str, channel_id, platform_msg_id: str
    ):
        """Store a mapping between a bridge ID and a platform-specific message ID."""
        try:
            normalized_channel = self._normalize_channel_id(channel_id)
            with self._session() as s:
                s.merge(
                    MessageMapping(
                        bridge_id=bridge_id,
                        instance_id=instance_id,
                        channel_id=normalized_channel,
                        platform_msg_id=platform_msg_id,
                        created_at=int(time.time()),
                    )
                )
                s.commit()
            self._maybe_purge_expired_mappings()
        except Exception as e:
            logger.error(f"Failed to save message mapping: {e}")

    def _maybe_purge_expired_mappings(self) -> None:
        now = int(time.time())
        if now - self._last_mapping_cleanup_at < _MESSAGE_MAPPING_CLEANUP_INTERVAL:
            return
        self.purge_expired_mappings(now)
        self._last_mapping_cleanup_at = now

    def purge_expired_mappings(self, now: int | None = None) -> int:
        """Delete mappings older than the configured retention period."""
        retention_days = int(config.get("database.message_mapping_retention_days", 30))
        if retention_days <= 0:
            return 0
        cutoff = int(now or time.time()) - retention_days * 86400
        try:
            with self._session() as s:
                result = s.execute(
                    delete(MessageMapping).where(MessageMapping.created_at < cutoff)
                )
                s.commit()
                return int(getattr(result, "rowcount", 0) or 0)
        except Exception as e:
            logger.error(f"Failed to purge expired message mappings: {e}")
            return 0

    def save_forward_page(
        self,
        page_id: str,
        instance_id: str,
        html_content: str,
        created_at: int,
        expires_at: int,
        destroyed_at: int | None = None,
    ) -> None:
        try:
            with self._session() as s:
                s.merge(
                    ForwardPage(
                        page_id=page_id,
                        instance_id=instance_id,
                        html_content=html_content,
                        created_at=created_at,
                        expires_at=expires_at,
                        destroyed_at=destroyed_at,
                    )
                )
                s.commit()
        except Exception as e:
            logger.error(f"Failed to save forward page: {e}")

    def save_forward_asset(
        self,
        asset_id: str,
        page_id: str,
        instance_id: str,
        mime: str,
        data: bytes,
        created_at: int,
        expires_at: int | None,
    ) -> None:
        try:
            with self._session() as s:
                s.merge(
                    ForwardAsset(
                        asset_id=asset_id,
                        page_id=page_id,
                        instance_id=instance_id,
                        mime=mime,
                        data=data,
                        created_at=created_at,
                        expires_at=expires_at,
                    )
                )
                s.commit()
        except Exception as e:
            logger.error(f"Failed to save forward asset: {e}")

    def get_forward_page(self, page_id: str) -> dict | None:
        with self._session() as s:
            row = s.get(ForwardPage, page_id)
            if row is None:
                return None
            return {
                "page_id": row.page_id,
                "instance_id": row.instance_id,
                "html_content": row.html_content,
                "created_at": row.created_at,
                "expires_at": row.expires_at,
                "destroyed_at": row.destroyed_at,
            }

    def get_forward_asset(self, asset_id: str) -> dict | None:
        with self._session() as s:
            row = s.get(ForwardAsset, asset_id)
            if row is None:
                return None
            return {
                "asset_id": row.asset_id,
                "page_id": row.page_id,
                "instance_id": row.instance_id,
                "mime": row.mime,
                "data": row.data,
                "created_at": row.created_at,
                "expires_at": row.expires_at,
            }

    def mark_forward_page_destroyed(
        self, page_id: str, destroyed_at: int | None = None
    ) -> bool:
        with self._session() as s:
            row = s.get(ForwardPage, page_id)
            if row is None:
                return False
            if row.destroyed_at is None:
                s.execute(
                    update(ForwardPage)
                    .where(ForwardPage.page_id == page_id)
                    .values(destroyed_at=destroyed_at or int(time.time()))
                )
                s.commit()
        return True

    def purge_expired_forward_assets(self, now: int | None = None) -> int:
        cutoff = int(now or time.time())
        with self._session() as s:
            result = s.execute(
                delete(ForwardAsset).where(
                    ForwardAsset.expires_at.is_not(None),
                    ForwardAsset.expires_at <= cutoff,
                )
            )
            s.commit()
            return int(getattr(result, "rowcount", 0) or 0)

    def purge_forward_assets_by_page_ids(self, page_ids: list[str]) -> int:
        if not page_ids:
            return 0
        with self._session() as s:
            result = s.execute(
                delete(ForwardAsset).where(ForwardAsset.page_id.in_(page_ids))
            )
            s.commit()
            return int(getattr(result, "rowcount", 0) or 0)

    def purge_expired_forward_pages(self, now: int | None = None) -> tuple[int, int]:
        cutoff = int(now or time.time())
        condition = (
            ForwardPage.expires_at <= cutoff
        ) | ForwardPage.destroyed_at.is_not(None)
        with self._session() as s:
            page_ids = list(
                s.execute(select(ForwardPage.page_id).where(condition)).scalars()
            )
            if not page_ids:
                return 0, 0

            assets = s.execute(
                delete(ForwardAsset).where(ForwardAsset.page_id.in_(page_ids))
            )
            pages = s.execute(delete(ForwardPage).where(condition))
            s.commit()
            return (
                int(getattr(pages, "rowcount", 0) or 0),
                int(getattr(assets, "rowcount", 0) or 0),
            )

    def get_bridge_id(self, instance_id: str, platform_msg_id: str) -> str | None:
        """Find the bridge ID for a given platform-specific message ID."""
        with self._session() as s:
            return s.execute(
                select(MessageMapping.bridge_id).where(
                    MessageMapping.instance_id == instance_id,
                    MessageMapping.platform_msg_id == platform_msg_id,
                )
            ).scalar_one_or_none()

    def get_platform_msg_id(
        self, bridge_id: str, instance_id: str, channel_id=None
    ) -> str | None:
        """Find the platform-specific message ID for a given bridge ID and target instance."""
        with self._session() as s:
            base_stmt = select(MessageMapping.platform_msg_id).where(
                MessageMapping.bridge_id == bridge_id,
                MessageMapping.instance_id == instance_id,
            )

            if channel_id is not None:
                # Try canonical form first.
                normalized = self._normalize_channel_id(channel_id)
                strict_stmt = base_stmt.where(MessageMapping.channel_id == normalized)
                strict_hit = s.execute(strict_stmt).scalars().first()
                if strict_hit:
                    return strict_hit

                # Compatibility for legacy rows written as plain str(dict(...)).
                legacy = str(channel_id)
                if legacy != normalized:
                    legacy_stmt = base_stmt.where(MessageMapping.channel_id == legacy)
                    legacy_hit = s.execute(legacy_stmt).scalars().first()
                    if legacy_hit:
                        return legacy_hit

            # Final fallback: if there are multiple rows, pick the first deterministically
            # instead of raising MultipleResultsFound.
            return s.execute(base_stmt).scalars().first()

    def get_platform_msg_ids(
        self, bridge_id: str, instance_id: str, channel_id=None
    ) -> list[str]:
        """Return ALL platform message IDs for a bridge ID and target instance.

        A single source message may fan out into several target messages (e.g.
        a long message split into parts). Recall needs every one of them.
        """
        with self._session() as s:
            base_stmt = select(MessageMapping.platform_msg_id).where(
                MessageMapping.bridge_id == bridge_id,
                MessageMapping.instance_id == instance_id,
            )

            if channel_id is not None:
                normalized = self._normalize_channel_id(channel_id)
                strict_hits = list(
                    s.execute(
                        base_stmt.where(MessageMapping.channel_id == normalized)
                    ).scalars()
                )
                if strict_hits:
                    return strict_hits

                legacy = str(channel_id)
                if legacy != normalized:
                    legacy_hits = list(
                        s.execute(
                            base_stmt.where(MessageMapping.channel_id == legacy)
                        ).scalars()
                    )
                    if legacy_hits:
                        return legacy_hits

            return list(s.execute(base_stmt).scalars())

    def delete_mapping_by_bridge_id(self, bridge_id: str) -> int:
        """Delete all message mappings tied to a bridge ID (used after recall)."""
        try:
            with self._session() as s:
                result = s.execute(
                    delete(MessageMapping).where(MessageMapping.bridge_id == bridge_id)
                )
                s.commit()
                return int(getattr(result, "rowcount", 0) or 0)
        except Exception as e:
            logger.error(f"Failed to delete message mapping: {e}")
            return 0

    # ------------------------------------------------------------------
    # Aggregate helpers (used by control-plane drivers like Workbench)
    # ------------------------------------------------------------------

    def session(self):
        """Return a managed DB session (context manager) for advanced queries."""
        return self._session()

    def stats(self) -> dict[str, int]:
        with self._session() as s:
            return {
                "message_mappings": int(
                    s.execute(select(func.count()).select_from(MessageMapping)).scalar()
                    or 0
                ),
                "user_mappings": int(
                    s.execute(select(func.count()).select_from(UserMapping)).scalar()
                    or 0
                ),
                "user_bindings": int(
                    s.execute(select(func.count()).select_from(UserBinding)).scalar()
                    or 0
                ),
                "binding_codes": int(
                    s.execute(select(func.count()).select_from(BindingCode)).scalar()
                    or 0
                ),
            }

    def load_metrics_counters(self) -> list[dict]:
        with self._session() as s:
            rows = s.execute(select(MetricsCounter)).scalars().all()
            return [
                {
                    "name": row.name,
                    "labels": row.labels,
                    "value": row.value or 0.0,
                }
                for row in rows
            ]

    def save_metrics_counters(self, rows: list[dict]) -> None:
        with self._session() as s:
            for row in rows:
                s.merge(
                    MetricsCounter(
                        name=str(row["name"]),
                        labels=str(row.get("labels") or "{}"),
                        value=float(row.get("value", 0.0)),
                        updated_at=int(row.get("updated_at", 0)),
                    )
                )
            s.commit()

    def recent_mappings(self, limit: int = 50) -> list[dict]:
        limit = max(1, min(int(limit), 500))
        with self._session() as s:
            rows = s.execute(
                select(
                    MessageMapping.bridge_id,
                    MessageMapping.instance_id,
                    MessageMapping.channel_id,
                    MessageMapping.platform_msg_id,
                )
                .order_by(MessageMapping.platform_msg_id.desc())
                .limit(limit)
            ).all()
            return [
                {
                    "bridge_id": r[0],
                    "instance_id": r[1],
                    "channel_id": r[2],
                    "platform_msg_id": r[3],
                }
                for r in rows
            ]

    def list_user_bindings(self, limit: int = 200) -> list[dict]:
        limit = max(1, min(int(limit), 1000))
        with self._session() as s:
            rows = s.execute(
                select(
                    UserBinding.global_user_id,
                    UserBinding.instance_id,
                    UserBinding.platform_user_id,
                )
                .order_by(
                    UserBinding.global_user_id.asc(),
                    UserBinding.instance_id.asc(),
                )
                .limit(limit)
            ).all()
        result: list[dict] = []
        by_global: dict[str, dict] = {}
        for global_id, inst, uid in rows:
            entry = by_global.get(global_id)
            if entry is None:
                entry = {"global_user_id": global_id, "accounts": []}
                by_global[global_id] = entry
                result.append(entry)
            entry["accounts"].append({"instance_id": inst, "platform_user_id": uid})
        return result


# Shared singleton

_msg_db_instance: MessageDB | None = None


def msg_db() -> MessageDB:
    """Get the shared MessageDB instance.

    This function implements lazy initialization to ensure the database
    is only initialized after the configuration has been loaded.

    Returns:
        The shared MessageDB instance.
    """
    global _msg_db_instance
    if _msg_db_instance is None:
        _msg_db_instance = MessageDB()
    return _msg_db_instance


def init_db(engine: Engine | None = None) -> None:
    """Initialize the database with an optional custom engine.

    This function allows explicit initialization of the database,
    useful for testing or when using a custom engine.

    Args:
        engine: Optional SQLAlchemy engine to use.
    """
    global _msg_db_instance
    _msg_db_instance = MessageDB(engine)


def db_target_version() -> int:
    """Return the target integer database version resolved from migration registry."""
    return MessageDB.target_db_version()
