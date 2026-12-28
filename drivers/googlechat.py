# Google Chat driver via Google Chat REST API.
#
# Receive: aiohttp HTTP server accepting POST events pushed by Google Chat
#          when a user sends a message to the bot.  Configure the bot's
#          endpoint URL in the Google Cloud Console:
#            APIs & Services → Google Chat API → Configuration →
#            Connection settings → HTTP endpoint URL
#
# Send:    Google Chat REST API using a service-account access token
#          (scope: chat.bot).  Token is cached and refreshed automatically.
#
# Config keys (under googlechat.<instance_id>):
#   service_account_file – Path to service account JSON key file (required*)
#   service_account_json – Inline service account JSON string    (alternative)
#   listen_path          – HTTP path  (default: "/google-chat/events")
#   webhook_secret       – Optional secret appended as an extra path segment
#                          (host:port/<listen_path>/<webhook_secret>); omitted when unset
#   endpoint_url         – Full public URL of this endpoint, e.g.
#                          "https://example.com/google-chat/events".
#                          When set, incoming requests are verified against
#                          Google's signed OIDC token.  Safe to omit in
#                          dev / behind a firewall.
#   max_file_size        – Max bytes per attachment (default: 50 MB)
#
# Rule channel keys:
#   space_name – Google Chat space resource name, e.g. "spaces/AAAA"
#
# * Exactly one of service_account_file or service_account_json is required.

from __future__ import annotations

import asyncio
import json
import uuid
from pathlib import Path
from typing import Any

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, PlainTextResponse
from pydantic import BaseModel, model_validator

from drivers import BaseDriver, DriverMeta, channel_field
from drivers.registry import register
from services import media
from services.config import UNSET, get_proxy
from services.config_schema import _DriverConfig
from services.message import Attachment, NormalizedMessage
from services.message_format import apply_rich_header

# Third-party libraries are imported inside GoogleChatDriver.__init__ so this
# module can be imported (e.g. for CLI hook discovery) without them.
aiohttp: Any = None
_ga_req: Any = None
_sa: Any = None
requests: Any = None
ProxyConnector: Any = None
HTTPAdapter: Any = None
Retry: Any = None


class GoogleChatConfig(_DriverConfig):
    service_account_file: str = ""
    service_account_json: str = ""
    listen_path: str = "/google-chat/events"
    webhook_secret: str = ""
    endpoint_url: str = ""
    max_file_size: int = 50 * 1024 * 1024
    proxy: str | None = UNSET

    @model_validator(mode="after")
    def _require_creds(self) -> "GoogleChatConfig":
        if not self.service_account_file and not self.service_account_json:
            raise ValueError(
                "requires 'service_account_file' or 'service_account_json'"
            )
        return self


_SCOPES = ["https://www.googleapis.com/auth/chat.bot"]
_API_BASE = "https://chat.googleapis.com/v1"


class GoogleChatChannel(BaseModel):
    space_name: str = channel_field("Space 名称", "Space Name", "spaces/AAAAxxxx")


class GoogleChatDriver(BaseDriver[GoogleChatConfig]):
    meta = DriverMeta(
        platform="googlechat",
        display_name="Google Chat",
        channel_model=GoogleChatChannel,
    )

    def __init__(self, instance_id: str, config: GoogleChatConfig, bridge):
        super().__init__(instance_id, config, bridge)
        global aiohttp, _ga_req, _sa, requests, ProxyConnector, HTTPAdapter, Retry
        import aiohttp
        import google.auth.transport.requests as _ga_req
        import google.oauth2.service_account as _sa
        import requests
        from aiohttp_socks import ProxyConnector
        from requests.adapters import HTTPAdapter
        from urllib3.util.retry import Retry

        self._session: aiohttp.ClientSession | None = None
        self._creds: _sa.Credentials | None = None
        self._token_lock: asyncio.Lock = asyncio.Lock()
        self._proxy = get_proxy(config.proxy)
        self._msg_queue: asyncio.Queue = asyncio.Queue()
        self._msg_worker_task: asyncio.Task | None = None

    # ------------------------------------------------------------------
    # Lifecycle
    # ------------------------------------------------------------------

    async def start(self):
        if self._proxy:
            connector = ProxyConnector.from_url(self._proxy, rdns=True)
            self.logger.info(f"use proxy {self._proxy}")
        else:
            connector = aiohttp.TCPConnector(ssl=True)

        try:
            if self.config.service_account_json:
                sa_info = json.loads(self.config.service_account_json)
            else:
                sa_info = json.loads(Path(self.config.service_account_file).read_text())
            self._creds = _sa.Credentials.from_service_account_info(
                sa_info, scopes=_SCOPES
            )
        except Exception as e:
            self.logger.error(
                f"Google Chat [{self.instance_id}] credentials load failed: {e}"
            )
            return

        self._session = aiohttp.ClientSession(connector=connector)
        self.bridge.register_sender(self.instance_id, self.send)

        route_path, log_path = self.webhook_route(
            self.config.listen_path, self.config.webhook_secret
        )
        app = FastAPI()
        app.add_api_route(route_path, self._handle_event, methods=["POST"])
        if self.http_server is None:
            self.logger.error(
                f"Google Chat [{self.instance_id}] shared HTTP server unavailable"
            )
            return
        self.http_server.mount(self.instance_id, self.config.listen_path, app)
        self.logger.info(
            f"Google Chat [{self.instance_id}] webhook mounted at {log_path}"
        )
        if self._msg_worker_task is None or self._msg_worker_task.done():
            self._msg_worker_task = asyncio.create_task(self._msg_worker())
        try:
            await asyncio.Event().wait()
        finally:
            await self._session.close()
            self._session = None

    # ------------------------------------------------------------------
    # Auth
    # ------------------------------------------------------------------

    async def _get_token(self) -> str:
        async with self._token_lock:
            if self._creds is None:
                return ""

            if not self._creds.valid:
                session: requests.Session | None = None
                try:
                    session = requests.Session()
                    if self._proxy:
                        session.proxies = {
                            "http": self._proxy,
                            "https": self._proxy,
                        }
                        self.logger.debug(
                            f"GoogleChat [{self.instance_id}] token refresh use proxy {self._proxy}"
                        )

                    # retry
                    retry_strategy = Retry(
                        total=3,
                        backoff_factor=1,
                        status_forcelist=[429, 500, 502, 503, 504],
                    )
                    adapter = HTTPAdapter(max_retries=retry_strategy)
                    session.mount("http://", adapter)
                    session.mount("https://", adapter)

                    # refresh token manually
                    request = _ga_req.Request(session=session)
                    await asyncio.to_thread(self._creds.refresh, request)

                    self.logger.debug(
                        f"Google Chat [{self.instance_id}] access token refreshed"
                    )
                except Exception as e:
                    self.logger.error(
                        f"Google Chat [{self.instance_id}] token refresh failed: {e}"
                    )
                    return ""
                finally:
                    if session is not None:
                        session.close()

            return self._creds.token or ""

    # ------------------------------------------------------------------
    # Receive
    # ------------------------------------------------------------------

    async def _handle_event(self, request: Request) -> JSONResponse | PlainTextResponse:
        if self.config.endpoint_url:
            auth = request.headers.get("Authorization", "")
            if not auth.startswith("Bearer "):
                return PlainTextResponse("Missing bearer token", status_code=403)
            if not await self._verify_token(auth[7:]):
                return PlainTextResponse("Invalid token", status_code=403)

        try:
            body = await request.body()
            event = json.loads(body)
        except json.JSONDecodeError:
            return PlainTextResponse("Bad JSON", status_code=400)
        except Exception:
            return PlainTextResponse("Receive Failed", status_code=500)

        if event.get("type") != "MESSAGE":
            # Acknowledge other events (ADDED_TO_SPACE, REMOVED_FROM_SPACE...)
            return JSONResponse({"text": ""})

        message = event.get("message", {})
        sender = message.get("sender", {})
        space = event.get("space", {})

        if sender.get("type") == "BOT":
            return JSONResponse({"text": ""})

        # argumentText strips the @mention prefix; fall back to full text
        text: str = message.get("argumentText") or message.get("text") or ""
        raw_space: str = space.get("name", "")
        space_name: str = (
            raw_space if raw_space.startswith("spaces/") else f"spaces/{raw_space}"
        )
        display_name: str = sender.get("displayName") or sender.get("name", "")
        user_id: str = sender.get("name", "")
        avatar: str = sender.get("avatarUrl", "")

        mentions = []
        if "annotations" in message:
            for ann in message["annotations"]:
                if ann.get("type") == "USER_MENTION":
                    user = ann.get("userMention", {}).get("user", {})
                    uid = user.get("name", "")  # e.g. "users/123456"
                    uname = user.get("displayName", "")
                    if uid:
                        mentions.append({"id": uid, "name": uname})
                        # Optional: replace <users/ID> in text with @Name if argumentText didn't do it?
                        # Google Chat text usually comes as "Hello <users/123>"
                        # We can clean it up for other platforms.
                        if uname:
                            text = text.replace(f"<{uid}>", f"@{uname}")

        attachments: list[Attachment] = []
        for att_raw in message.get("attachments", []):
            att = await self._download_attachment(att_raw, self.config.max_file_size)
            if att is not None:
                attachments.append(att)

        if not text.strip() and not attachments:
            return JSONResponse({"text": ""})

        normalized = NormalizedMessage(
            platform="googlechat",
            instance_id=self.instance_id,
            channel={"space_name": space_name},
            nickname=display_name,
            user_id=user_id,
            user_avatar=avatar,
            text=text,
            attachments=attachments,
            mentions=mentions,
            source_proxy=self._media_proxy,
        )
        self._msg_queue.put_nowait(normalized)
        return JSONResponse({"text": ""})

    async def _msg_worker(self) -> None:
        while True:
            msg = await self._msg_queue.get()
            try:
                await self.bridge.on_message(msg)
            except asyncio.CancelledError:
                raise
            except Exception as e:
                self.logger.error(f"message handler error: {e}")
            finally:
                self._msg_queue.task_done()

    async def _verify_token(self, token: str) -> bool:
        import google.oauth2.id_token as _id_token

        try:
            info = await asyncio.to_thread(
                _id_token.verify_oauth2_token,
                token,
                _ga_req.Request(),
                self.config.endpoint_url,
            )
            return info.get("email") == "chat@system.gserviceaccount.com"
        except Exception as e:
            self.logger.warning(
                f"Google Chat [{self.instance_id}] request verification failed: {e}"
            )
            return False

    async def _download_attachment(
        self, att_raw: dict, max_size: int
    ) -> Attachment | None:
        download_uri = att_raw.get("downloadUri", "")
        ct = att_raw.get("contentType", "application/octet-stream")
        name = att_raw.get("contentName", "attachment")
        att_type = media.mime_to_attachment_type(ct)

        if not download_uri or self._session is None:
            return Attachment(
                type=att_type, url=download_uri, name=name, size=-1, data=None
            )

        token = await self._get_token()
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        try:
            async with self._session.get(download_uri, headers=headers) as resp:
                if resp.status != 200:
                    return Attachment(
                        type=att_type, url=download_uri, name=name, size=-1, data=None
                    )
                data = await resp.read()
                if len(data) > max_size:
                    self.logger.debug(
                        f"Google Chat [{self.instance_id}] attachment "
                        f"{name!r} exceeds size limit, skipping data"
                    )
                    return Attachment(
                        type=att_type,
                        url=download_uri,
                        name=name,
                        size=len(data),
                        data=None,
                    )
                return Attachment(
                    type=att_type, url="", name=name, size=len(data), data=data
                )
        except Exception as e:
            self.logger.warning(
                f"Google Chat [{self.instance_id}] attachment download failed: {e}"
            )
            return Attachment(
                type=att_type, url=download_uri, name=name, size=-1, data=None
            )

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
        reply_to_id = kwargs.get("reply_to_id")

        if self._session is None:
            self.logger.warning(
                f"Google Chat [{self.instance_id}] send: driver not started"
            )
            return

        space_name = channel.get("space_name", "")
        if not space_name:
            self.logger.warning(
                f"Google Chat [{self.instance_id}] send: "
                f"no space_name in channel {channel}"
            )
            return

        # Accept bare ID ("AAQAXiYeDA4X") or full resource name ("spaces/AAQAXiYeDA4X")
        if not space_name.startswith("spaces/"):
            space_name = f"spaces/{space_name}"

        token = await self._get_token()
        if not token:
            self.logger.error(
                f"Google Chat [{self.instance_id}] send: could not obtain access token"
            )
            return

        headers = {
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
        }
        api_url = f"{_API_BASE}/{space_name}/messages"

        rich_header = kwargs.get("rich_header")
        if rich_header:
            text = apply_rich_header(text, rich_header, style="google_chat")

        if reply_to_id:
            text = f"> [Reply]\n{text}"

        # Handle mentions: replace @Name with <users/ID>
        mentions = kwargs.get("mentions", [])
        for m in mentions:
            # Google Chat mention format: <users/12345>
            text = text.replace(f"@{m['name']}", f"<{m['id']}>")

        if text.strip():
            await self._post_message(api_url, headers, {"text": text})

        source_proxy = self._source_proxy_from_kwargs(kwargs)

        for att in attachments or []:
            if not att.url and att.data is None:
                continue

            # Images with a public URL → card widget (renders inline, no upload needed)
            if att.type == "image" and att.url:
                await self._post_message(
                    api_url,
                    headers,
                    {
                        "cardsV2": [
                            {
                                "cardId": "img",
                                "card": {
                                    "sections": [
                                        {
                                            "widgets": [
                                                {
                                                    "image": {
                                                        "imageUrl": att.url,
                                                        "altText": att.name or "image",
                                                    }
                                                }
                                            ]
                                        }
                                    ]
                                },
                            }
                        ]
                    },
                )
                continue

            # All other attachments (or images with bytes only) → multipart upload
            result = await media.fetch_attachment(
                att, self.config.max_file_size, source_proxy
            )
            if not result:
                label = att.name or att.url or ""
                await self._post_message(
                    api_url,
                    headers,
                    {"text": f"[{att.type.capitalize()}: {label}]"},
                )
                continue

            data_bytes, mime = result
            await self._post_media(space_name, headers, data_bytes, mime)

    async def _post_media(
        self,
        space_name: str,
        headers: dict,
        data_bytes: bytes,
        mime: str,
    ) -> None:
        """Upload a file via the Google Chat multipart media upload endpoint."""
        if self._session is None:
            self.logger.warning("_post_media: session is not ready")
            return
        boundary = uuid.uuid4().hex
        meta = json.dumps({}).encode()
        body = (
            f"--{boundary}\r\nContent-Type: application/json\r\n\r\n".encode()
            + meta
            + f"\r\n--{boundary}\r\nContent-Type: {mime}\r\n"
            f"Content-Transfer-Encoding: binary\r\n\r\n".encode()
            + data_bytes
            + f"\r\n--{boundary}--".encode()
        )
        upload_url = f"https://upload.googleapis.com/upload/v1/{space_name}/messages"
        upload_headers = {
            "Authorization": headers["Authorization"],
            "Content-Type": f"multipart/related; boundary={boundary}",
        }
        try:
            async with self._session.post(
                upload_url,
                data=body,
                headers=upload_headers,
                params={"uploadType": "multipart"},
            ) as resp:
                if resp.status not in (200, 201):
                    text = await resp.text()
                    self.logger.error(
                        f"Google Chat [{self.instance_id}] media upload failed "
                        f"HTTP {resp.status}: {text[:200]}"
                    )
        except Exception as e:
            self.logger.error(
                f"Google Chat [{self.instance_id}] media upload error: {e}"
            )

    async def _post_message(self, url: str, headers: dict, body: dict) -> None:
        if self._session is None:
            self.logger.warning("_post_message: session is not ready")
            return
        try:
            async with self._session.post(url, json=body, headers=headers) as resp:
                if resp.status not in (200, 201):
                    text = await resp.text()
                    self.logger.error(
                        f"Google Chat [{self.instance_id}] post failed "
                        f"HTTP {resp.status}: {text[:200]}"
                    )
        except Exception as e:
            self.logger.error(f"Google Chat [{self.instance_id}] post error: {e}")


register("googlechat", GoogleChatConfig, GoogleChatDriver)
