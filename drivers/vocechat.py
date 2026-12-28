# VoceChat driver.
#
# Receive: aiohttp HTTP server acting as the bot's webhook endpoint.
#          VoceChat POSTs a JSON event for each new message; the endpoint
#          also responds to GET (health-check) with 200 so VoceChat can
#          validate the URL.
#
# Send:    POST /api/bot/send_to_group/{gid}  — channel message
#          POST /api/bot/send_to_user/{uid}   — direct message
#          Files are uploaded first via POST /api/bot/file/upload, then
#          referenced with Content-Type: vocechat/file.
#
# Config keys (under vocechat.<instance_id>):
#   server_url    – Base URL of the VoceChat server (required),
#                   e.g. "https://chat.example.com"
#   api_key       – Bot API key shown in the bot settings page (required)
#   listen_path   – HTTP path for the webhook endpoint
#                   (default: "/vocechat/webhook")
#   webhook_secret – Optional secret appended as an extra path segment
#                    (host:port/<listen_path>/<webhook_secret>). Omitted from
#                    the URL when unset.
#   max_file_size – Max bytes per attachment (default: 50 MB)
#
# Rule channel keys (one of):
#   gid – VoceChat group/channel ID  (integer or string)
#   uid – VoceChat user ID for DMs   (integer or string)

from __future__ import annotations

from typing import Any

import asyncio
import json

from fastapi import FastAPI, Request
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel

from drivers import BaseDriver, DriverMeta, channel_field
from drivers.registry import register
from services import media
from services.config import UNSET, get_proxy
from services.config_schema import _DriverConfig
from services.message import Attachment, NormalizedMessage
from services.message_format import apply_rich_header
from services.util import LRUDict


# Third-party libraries are imported inside VoceChatDriver.__init__ so this module can be
# imported (e.g. for CLI hook discovery) without them.
aiohttp: Any = None
ProxyConnector: Any = None


class VoceChatConfig(_DriverConfig):
    server_url: str
    api_key: str
    listen_path: str = "/vocechat/webhook"
    webhook_secret: str = ""
    max_file_size: int = 50 * 1024 * 1024
    proxy: str | None = UNSET


class VoceChatChannel(BaseModel):
    gid: str | None = channel_field("群组 ID", "Group ID", "1", default=None)
    uid: str | None = channel_field("私聊用户 ID", "User ID", "2", default=None)


class VoceChatDriver(BaseDriver[VoceChatConfig]):
    meta = DriverMeta(
        platform="vocechat",
        display_name="VoceChat",
        channel_model=VoceChatChannel,
    )

    def __init__(self, instance_id: str, config: VoceChatConfig, bridge):
        super().__init__(instance_id, config, bridge)
        global aiohttp, ProxyConnector
        import aiohttp
        from aiohttp_socks import ProxyConnector

        self._session: aiohttp.ClientSession | None = None
        # uid → (name, avatar)
        self._user_cache: LRUDict[int, tuple[str, str]] = LRUDict(maxsize=1000)
        self._proxy = get_proxy(config.proxy)
        self._msg_queue: asyncio.Queue = asyncio.Queue()
        self._msg_worker_task: asyncio.Task | None = None

    # ------------------------------------------------------------------
    # Lifecycle
    # ------------------------------------------------------------------

    async def start(self):
        if self._proxy:
            self.logger.info(f"using proxy {self._proxy}")
            connector = ProxyConnector.from_url(self._proxy, rdns=True)
        else:
            connector = aiohttp.TCPConnector(ssl=True)

        self._session = aiohttp.ClientSession(
            headers={"x-api-key": self.config.api_key}, connector=connector
        )
        self.bridge.register_sender(self.instance_id, self.send)

        route_path, log_path = self.webhook_route(
            self.config.listen_path, self.config.webhook_secret
        )
        app = FastAPI()
        app.add_api_route(route_path, self._handle_health, methods=["GET"])
        app.add_api_route(route_path, self._handle_event, methods=["POST"])
        if self.http_server is None:
            self.logger.error(
                f"VoceChat [{self.instance_id}] shared HTTP server unavailable"
            )
            return
        self.http_server.mount(self.instance_id, self.config.listen_path, app)
        self.logger.info(f"VoceChat [{self.instance_id}] webhook mounted at {log_path}")
        if self._msg_worker_task is None or self._msg_worker_task.done():
            self._msg_worker_task = asyncio.create_task(self._msg_worker())
        try:
            await asyncio.Event().wait()
        finally:
            await self._session.close()
            self._session = None

    # ------------------------------------------------------------------
    # Receive
    # ------------------------------------------------------------------

    @staticmethod
    async def _handle_health(_: Request) -> PlainTextResponse:
        """Health-check: VoceChat verifies the URL with a GET before saving it."""
        return PlainTextResponse("ok", status_code=200)

    async def _handle_event(self, request: Request) -> PlainTextResponse:
        try:
            body = await request.body()
            event = json.loads(body)
        except json.JSONDecodeError:
            return PlainTextResponse("Bad JSON", status_code=400)
        except Exception:
            return PlainTextResponse("Handle failed", status_code=500)

        self._msg_queue.put_nowait(event)
        return PlainTextResponse("ok", status_code=200)

    async def _msg_worker(self) -> None:
        while True:
            event = await self._msg_queue.get()
            try:
                await self._dispatch(event)
            except asyncio.CancelledError:
                raise
            except Exception as e:
                self.logger.error(f"message handler error: {e}")
            finally:
                self._msg_queue.task_done()

    async def _dispatch(self, event: dict) -> None:
        detail = event.get("detail", {})
        # Only handle normal posts and replies; skip edits, deletes, reactions
        if detail.get("type") not in ("normal", "reply"):
            return

        content_type: str = detail.get("content_type", "")
        content: str = detail.get("content", "") or ""
        from_uid: int = event.get("from_uid", 0)
        target: dict = event.get("target", {})

        # Derive the channel dict from the target
        if "gid" in target:
            channel = {"gid": target["gid"]}
        elif "uid" in target:
            # DM: the target uid is the bot; route replies back to the sender
            channel = {"uid": from_uid}
        else:
            return

        server = self.config.server_url.rstrip("/")

        text = ""
        attachments: list[Attachment] = []

        if content_type in ("text/plain", "text/markdown"):
            text = content.strip()
        elif content_type == "vocechat/file":
            att = await self._fetch_file_msg(content, server, self.config.max_file_size)
            if att:
                attachments.append(att)
        else:
            # Unsupported content type — skip silently
            return

        if not text and not attachments:
            return

        display_name, avatar = await self._get_user_info(from_uid, server)

        normalized = NormalizedMessage(
            platform="vocechat",
            instance_id=self.instance_id,
            channel=channel,
            nickname=display_name,
            user_id=str(from_uid),
            user_avatar=avatar,
            text=text,
            attachments=attachments,
            message_id=str(event.get("mid", "")),
            reply_parent=str(detail.get("parent_mid", ""))
            if detail.get("parent_mid")
            else None,
            source_proxy=self._media_proxy,
        )
        await self.bridge.on_message(normalized)

    async def _get_user_info(self, uid: int, server: str) -> tuple[str, str]:
        if uid in self._user_cache:
            return self._user_cache[uid]
        if self._session is None:
            return str(uid), ""

        name, avatar = str(uid), ""
        try:
            async with self._session.get(
                f"{server}/api/bot/user/{uid}",
                params={"uid": uid},
            ) as resp:
                if resp.status == 200:
                    u = await resp.json(content_type=None)
                    name = u.get("name") or str(uid)
                    avatar = f"{server}/api/resource/avatar?uid={uid}"
                else:
                    body = await resp.text()
                    self.logger.warning(
                        f"VoceChat [{self.instance_id}] user lookup for uid={uid} "
                        f"failed HTTP {resp.status}: {body[:200]}"
                    )
        except Exception as e:
            self.logger.warning(
                f"VoceChat [{self.instance_id}] user lookup for uid={uid} error: {e}"
            )

        self._user_cache[uid] = (name, avatar)
        return name, avatar

    async def _fetch_file_msg(
        self, content: str, server: str, max_size: int
    ) -> Attachment | None:
        """Download the file referenced by a vocechat/file message."""
        try:
            ref = json.loads(content)
            path = ref.get("path", "")
        except Exception:
            path = content.strip()

        if not path or self._session is None:
            return None

        url = f"{server}/api/resource/file?path={path}"
        try:
            async with self._session.get(url) as resp:
                if resp.status != 200:
                    return None
                data = await resp.read()
                if len(data) > max_size:
                    self.logger.debug(
                        f"VoceChat [{self.instance_id}] file {path!r} "
                        f"exceeds size limit"
                    )
                    return None
                ct = resp.content_type or "application/octet-stream"
                name = path.rsplit("/", 1)[-1] or "attachment"
                return Attachment(
                    type=media.mime_to_attachment_type(ct),
                    url="",
                    name=name,
                    size=len(data),
                    data=data,
                )
        except Exception as e:
            self.logger.warning(f"file download failed: {e}")
            return None

    # ------------------------------------------------------------------
    # Send
    # ------------------------------------------------------------------

    async def send(
        self,
        channel: dict,
        text: str,
        attachments: list[Attachment] | None = None,
        **kwargs,
    ):
        if self._session is None:
            self.logger.warning("send: driver not started")
            return None

        gid = channel.get("gid")
        uid = channel.get("uid")
        if gid is None and uid is None:
            self.logger.warning(
                f"VoceChat [{self.instance_id}] send: "
                f"no gid or uid in channel {channel}"
            )
            return None

        server = self.config.server_url.rstrip("/")

        endpoint = (
            f"{server}/api/bot/send_to_group/{gid}"
            if gid is not None
            else f"{server}/api/bot/send_to_user/{uid}"
        )

        reply_to_id = kwargs.get("reply_to_id")
        msg_ids = []

        rich_header = kwargs.get("rich_header")
        if rich_header:
            text = apply_rich_header(text, rich_header, style="markdown")

        # Handle mentions: replace @Name with @VoceChatName
        mentions = kwargs.get("mentions", [])
        for m in mentions:
            # We need the user's name on VoceChat to mention them
            # We have their ID.
            try:
                # _get_user_info caches the result
                name, _ = await self._get_user_info(int(m["id"]), server)
                if name:
                    text = text.replace(f"@{m['name']}", f"@{name}")
            except Exception:
                self.logger.debug(
                    f"VoceChat [{self.instance_id}] get user info for mention {m} failed"
                )

        if text.strip():
            # Use markdown if rich_header was applied; plain text otherwise
            ct = "text/markdown" if rich_header else "text/plain"
            mid = await self._post_message(endpoint, text.encode(), ct, reply_to_id)
            if mid:
                msg_ids.append(mid)

        source_proxy = self._source_proxy_from_kwargs(kwargs)
        for att in attachments or []:
            if not att.url and att.data is None:
                continue
            result = await media.fetch_attachment(
                att, self.config.max_file_size, source_proxy
            )
            if not result:
                label = att.name or att.url or ""
                mid = await self._post_message(
                    endpoint,
                    f"[{att.type.capitalize()}: {label}]".encode(),
                    "text/plain",
                    reply_to_id,
                )
                if mid:
                    msg_ids.append(mid)
                continue

            data_bytes, mime = result
            fname = media.filename_for(att.name, mime)
            file_path = await self._upload_file(server, data_bytes, fname, mime)
            if file_path:
                body = json.dumps({"path": file_path}).encode()
                mid = await self._post_message(
                    endpoint, body, "vocechat/file", reply_to_id
                )
                if mid:
                    msg_ids.append(mid)
            else:
                label = att.name or fname
                mid = await self._post_message(
                    endpoint,
                    f"[{att.type.capitalize()}: {label}]".encode(),
                    "text/plain",
                    reply_to_id,
                )
                if mid:
                    msg_ids.append(mid)

        return msg_ids if msg_ids else None

    async def _post_message(
        self, url: str, body: bytes, content_type: str, reply_to_id: str | None = None
    ) -> str | None:
        if self._session is None:
            self.logger.warning(
                f"VoceChat [{self.instance_id}] _post_message: session not started"
            )
            return None
        # VoceChat bot API handles replies via parent_mid in a JSON wrapper or
        # as a query parameter for some endpoints. Let's try parent_mid query param.
        if reply_to_id:
            url += f"{'&' if '?' in url else '?'}parent_mid={reply_to_id}"

        try:
            async with self._session.post(
                url,
                data=body,
                headers={"Content-Type": content_type},
            ) as resp:
                if resp.status in (200, 201):
                    # VoceChat returns a JSON with the new message ID as 'mid'
                    # or sometimes as raw number if it's text/plain response.
                    res_text = await resp.text()
                    try:
                        res_json = json.loads(res_text)
                        return str(res_json.get("mid", ""))
                    except Exception:
                        return res_text.strip().strip('"')
                else:
                    text = await resp.text()
                    self.logger.error(
                        f"VoceChat [{self.instance_id}] send failed "
                        f"HTTP {resp.status}: {text[:200]}"
                    )
        except Exception as e:
            self.logger.error(f"send error: {e}")
        return None

    async def _upload_file(
        self,
        server: str,
        data: bytes,
        fname: str,
        mime: str,
    ) -> str | None:
        """Upload a file using VoceChat's two-step API and return its path."""
        if self._session is None:
            return None

        # Step 1: prepare — get a file_id (plain UUID string)
        try:
            async with self._session.post(
                f"{server}/api/bot/file/prepare",
                json={"content_type": mime, "filename": fname},
            ) as resp:
                if resp.status not in (200, 201):
                    body = await resp.text()
                    self.logger.error(
                        f"VoceChat [{self.instance_id}] file prepare failed "
                        f"HTTP {resp.status}: {body[:200]}"
                    )
                    return None
                file_id = (await resp.text()).strip().strip('"')
        except Exception as e:
            self.logger.error(f"file prepare error: {e}")
            return None

        # Step 2: upload — multipart with file_id, chunk_data, chunk_is_last
        form = aiohttp.FormData()
        form.add_field("file_id", file_id)
        form.add_field("chunk_data", data, filename=fname, content_type=mime)
        form.add_field("chunk_is_last", "true")
        try:
            async with self._session.post(
                f"{server}/api/bot/file/upload", data=form
            ) as resp:
                if resp.status not in (200, 201):
                    body = await resp.text()
                    self.logger.error(
                        f"VoceChat [{self.instance_id}] file upload failed "
                        f"HTTP {resp.status}: {body[:200]}"
                    )
                    return None
                js = await resp.json(content_type=None)
                return js.get("path")
        except Exception as e:
            self.logger.error(f"file upload error: {e}")
            return None


register("vocechat", VoceChatConfig, VoceChatDriver)
