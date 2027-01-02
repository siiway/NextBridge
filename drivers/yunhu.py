# Yunhu (云湖) driver.
# Receive: webhook HTTP server (aiohttp) — Yunhu POSTs events to our endpoint.
# Send:    HTTP POST to the Yunhu open API (async, no dependency on the
#           sync-only yunhu.Openapi helper class).
#
# Config keys (under yunhu.<instance_id>):
#   token          – Bot token from the Yunhu control console (required)
#   webhook_path   – HTTP path for the webhook endpoint (default "/yunhu-webhook")
#   webhook_secret – Optional secret appended to the webhook URL as an extra
#                    path segment (host:port/<webhook_path>/<webhook_secret>).
#                    When unset the URL stays host:port/<webhook_path>.
#   proxy_host   – Cloudflare Worker base URL for the media proxy.
#                  /pfp?url=  is used for Yunhu CDN avatars (adds Referer).
#                  /media?url= is used for external CDN URLs (e.g. Discord)
#                  that are blocked in China so Yunhu's servers can't reach them.
#
# Rule channel keys:
#   chat_id   – Yunhu chat (group) ID
#   chat_type – "group" or "user" (default "group")

from __future__ import annotations

from typing import Any, Literal

from drivers.registry import register
import asyncio
from urllib.parse import quote, urlparse

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

import services.media as media
from services.message import Attachment, NormalizedMessage
from services.config_schema import _DriverConfig
from services.message_format import apply_rich_header
from services.config import get_proxy, UNSET
from drivers import BaseDriver, DriverMeta, channel_field


# Third-party libraries are imported inside YunhuDriver.__init__ so this module can be
# imported (e.g. for CLI hook discovery) without them.
aiohttp: Any = None
ProxyConnector: Any = None


class YunhuConfig(_DriverConfig):
    token: str = ""
    webhook_path: str = "/yunhu-webhook"
    webhook_secret: str = ""
    proxy_host: str = "https://yh-proxy.siiway.top"
    max_file_size: int = 10 * 1024 * 1024
    proxy: str | None = UNSET


_SEND_URL = "https://chat-go.jwzhd.com/open-apis/v1/bot/send"
_IMAGE_UPLOAD_URL = "https://chat-go.jwzhd.com/open-apis/v1/image/upload"
_FILE_UPLOAD_URL = "https://chat-go.jwzhd.com/open-apis/v1/file/upload"
_VIDEO_UPLOAD_URL = "https://chat-go.jwzhd.com/open-apis/v1/video/upload"

# Yunhu's own CDN — no need to proxy through /media
_YUNHU_CDN_SUFFIXES = (".jwznb.com", ".jwzhd.com")
# External domains to route through /media when proxy_host is configured
_PROXY_MEDIA_SUFFIXES = (".discordapp.com", ".discordapp.net", ".discord.com")


class YunhuChannel(BaseModel):
    chat_id: str = channel_field("群聊 / 用户 ID", "Chat ID", "12345678")
    chat_type: Literal["group", "user"] = channel_field(
        "聊天类型", "Chat Type", "group", default="group"
    )


class YunhuDriver(BaseDriver[YunhuConfig]):
    meta = DriverMeta(
        platform="yunhu",
        display_name="Yunhu",
        names={"zh": "云湖"},
        channel_model=YunhuChannel,
    )

    def __init__(self, instance_id: str, config: YunhuConfig, bridge):
        super().__init__(instance_id, config, bridge)
        global aiohttp, ProxyConnector
        import aiohttp
        from aiohttp_socks import ProxyConnector

        self._token: str = config.token
        self._session: aiohttp.ClientSession | None = None
        self._proxy = get_proxy(config.proxy)

    # ------------------------------------------------------------------
    # Lifecycle
    # ------------------------------------------------------------------

    async def start(self):
        self.bridge.register_sender(self.instance_id, self.send)

        if not self._token:
            self.logger.warning("no token configured — send disabled")

        if self._proxy:
            self.logger.info(f"using proxy {self._proxy}")
            connector = ProxyConnector.from_url(self._proxy, rdns=True)
        else:
            connector = aiohttp.TCPConnector(ssl=True)

        self._session = aiohttp.ClientSession(connector=connector)

        path: str = self.config.webhook_path
        # When a secret is configured the webhook URL becomes
        # host:port/<webhook_path>/<webhook_secret>; otherwise it stays bare.
        route_path, log_path = self.webhook_route(path, self.config.webhook_secret)

        app = FastAPI()
        app.add_api_route(route_path, self._handle_webhook, methods=["POST"])
        if self.http_server is None:
            self.logger.error("shared HTTP server unavailable")
            return
        self.http_server.mount(self.instance_id, path, app)
        self.logger.info(f"webhook mounted at {log_path}")

        await asyncio.Event().wait()  # run indefinitely

    # ------------------------------------------------------------------
    # Helpers
    # ------------------------------------------------------------------

    def _proxy_host(self) -> str:
        return self.config.proxy_host.rstrip("/")

    def _proxy_pfp(self, url: str) -> str:
        """Route a Yunhu CDN URL through /pfp so downstream fetchers get the
        required Referer header injected by the Worker."""
        host = self._proxy_host()
        if not host or not url:
            return url
        return f"{host}/pfp?url={quote(url, safe='')}"

    def _proxy_media(self, url: str) -> str:
        """Rewrite an outgoing attachment URL through the proxy when needed.

        - Yunhu CDN URLs (*.jwznb.com / *.jwzhd.com): pass through unchanged —
          Yunhu's own servers can fetch from their own CDN.
        - Discord CDN URLs: rewrite to /media so Yunhu's servers (in China) can
          reach them through Cloudflare.
        - Unknown domains: pass through unchanged.
        """
        host = self._proxy_host()
        if not host or not url:
            return url
        try:
            hostname = urlparse(url).hostname or ""
        except Exception:
            return url
        if any(
            hostname == s.lstrip(".") or hostname.endswith(s)
            for s in _YUNHU_CDN_SUFFIXES
        ):
            return url  # Yunhu's own CDN — no proxy needed on the send side
        if any(
            hostname == s.lstrip(".") or hostname.endswith(s)
            for s in _PROXY_MEDIA_SUFFIXES
        ):
            return f"{host}/media?url={quote(url, safe='')}"
        return url  # unknown domain — pass through unchanged

    async def _upload_to_yunhu(
        self, data_bytes: bytes, filename: str, content_type: str, upload_type: str
    ) -> str | None:
        """Upload a file to Yunhu and return its key (imageKey, videoKey, fileKey)."""
        if self._session is None:
            return None

        # Determine the upload URL and field name based on upload_type
        match upload_type:
            case "image":
                url = f"{_IMAGE_UPLOAD_URL}?token={self._token}"
                field = "image"
                key_name = "imageKey"
            case "video":
                url = f"{_VIDEO_UPLOAD_URL}?token={self._token}"
                field = "video"
                key_name = "videoKey"
            case _:
                url = f"{_FILE_UPLOAD_URL}?token={self._token}"
                field = "file"
                key_name = "fileKey"

        form = aiohttp.FormData()
        form.add_field(field, data_bytes, filename=filename, content_type=content_type)

        try:
            async with self._session.post(url, data=form) as resp:
                if resp.status == 200:
                    res = await resp.json()
                    if res.get("code") == 1:
                        return res.get("data", {}).get(key_name)
                    self.logger.error(f"upload failed API error: {res}")
                else:
                    body = await resp.text()
                    self.logger.error(f"upload failed HTTP {resp.status}: {body}")
        except Exception as e:
            self.logger.error(f"upload error: {e}")
        return None

    # ------------------------------------------------------------------
    # Receive
    # ------------------------------------------------------------------

    async def _handle_webhook(self, request: Request) -> JSONResponse:
        try:
            data = await request.json()
            event_type: str = data.get("header", {}).get("eventType", "")
            event: dict = data.get("event", {})

            if event_type in ("message.receive.normal", "message.receive.instruction"):
                await self._on_message(event)
        except Exception as e:
            self.logger.error(
                f"webhook handler error: {e} Traceback: {e.__traceback__}"
            )

        # Yunhu expects a 200 with code=0 to acknowledge receipt
        return JSONResponse({"code": 0})

    async def _on_message(self, event: dict):
        sender: dict = event.get("sender", {})
        message: dict = event.get("message", {})

        chat_id: str = str(message.get("chatId", ""))
        chat_type: str = message.get("chatType", "group")
        user_id: str = str(sender.get("senderId", ""))
        username: str = sender.get("senderNickname", "") or user_id
        raw_avatar: str = sender.get("senderAvatarUrl", "")
        avatar = self._proxy_pfp(raw_avatar)

        content_type: str = message.get("contentType", "")
        content: dict = message.get("content", {})

        text = ""
        attachments: list[Attachment] = []

        match content_type:
            case "text" | "markdown":
                text = content.get("text", "")
            case "image":
                url = self._proxy_pfp(content.get("imageUrl", ""))
                name = content.get("imageName", "image.jpg")
                if url:
                    attachments.append(Attachment(type="image", url=url, name=name))
            case "video":
                url = self._proxy_pfp(content.get("videoUrl", ""))
                name = content.get("videoName", "video.mp4")
                if url:
                    attachments.append(Attachment(type="video", url=url, name=name))
            case "file":
                self.logger.debug(
                    f"ignoring received file message: {message.get('msgId') or message.get('messageId') or ''}"
                )

        if not text.strip() and not attachments:
            return

        # Handle both msgId (webhook) and messageId (sometimes used)
        mid = message.get("msgId") or message.get("messageId")
        # Handle both parentId and parent_id
        pid = message.get("parentId") or message.get("parent_id")

        msg = NormalizedMessage(
            platform="yunhu",
            instance_id=self.instance_id,
            channel={"chat_id": chat_id, "chat_type": chat_type},
            nickname=username,
            user_id=user_id,
            user_avatar=avatar,
            text=text,
            attachments=attachments,
            message_id=str(mid) if mid else None,
            reply_parent=str(pid) if pid else None,
            source_proxy=self._media_proxy,
            is_dm=chat_type == "user",
        )
        await self.bridge.on_message(msg)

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
        chat_id = channel.get("chat_id")
        if not chat_id:
            self.logger.warning(f"send: no chat_id in channel {channel}")
            return None
        if not self._token:
            self.logger.warning("send: no token, message dropped")
            return None
        if self._session is None:
            self.logger.warning("send: session not ready, message dropped")
            return None

        chat_type: str = channel.get("chat_type", "group")
        reply_to_id = kwargs.get("reply_to_id")
        msg_ids = []

        rich_header = kwargs.get("rich_header")
        if rich_header:
            text = apply_rich_header(text, rich_header, style="plain")

        # Build the list of payloads to send: text first, then each attachment
        # as its native Yunhu content type.
        payloads: list[dict] = []

        def _add_common(p):
            p.update({"recvId": str(chat_id), "recvType": chat_type})
            if reply_to_id:
                p["parentId"] = str(reply_to_id)
            return p

        if text:
            payloads.append(
                _add_common(
                    {
                        "contentType": "text",
                        "content": {"text": text},
                    }
                )
            )

        source_proxy = self._source_proxy_from_kwargs(kwargs)
        for att in attachments or []:
            if not att.url and att.data is None:
                continue

            # Fetch the data first
            result = await media.fetch_attachment(
                att, self.config.max_file_size, source_proxy
            )
            if not result:
                label = att.name or att.url or ""
                fallback = f"[{att.type.capitalize()}: {label}]"
                if payloads and payloads[0]["contentType"] == "text":
                    payloads[0]["content"]["text"] += f"\n{fallback}"
                else:
                    payloads.append(
                        _add_common(
                            {
                                "contentType": "text",
                                "content": {"text": fallback},
                            }
                        )
                    )
                continue

            data_bytes, mime = result
            name = media.filename_for(att.name, mime)

            # Upload to Yunhu and get the key
            key = await self._upload_to_yunhu(data_bytes, name, mime, att.type)
            if not key:
                fallback = f"[{att.type.capitalize()}: {name}]"
                if payloads and payloads[0]["contentType"] == "text":
                    payloads[0]["content"]["text"] += f"\n{fallback}"
                else:
                    payloads.append(
                        _add_common(
                            {
                                "contentType": "text",
                                "content": {"text": fallback},
                            }
                        )
                    )
                continue

            match att.type:
                case "image":
                    payloads.append(
                        _add_common(
                            {
                                "contentType": "image",
                                "content": {"imageKey": key},
                            }
                        )
                    )
                case "video":
                    payloads.append(
                        _add_common(
                            {
                                "contentType": "video",
                                "content": {"videoKey": key},
                            }
                        )
                    )
                case _:  # voice / file / unknown
                    payloads.append(
                        _add_common(
                            {
                                "contentType": "file",
                                "content": {"fileKey": key},
                            }
                        )
                    )

        if not payloads:
            return None

        for payload in payloads:
            try:
                async with self._session.post(
                    f"{_SEND_URL}?token={self._token}",
                    json=payload,
                    headers={"Content-Type": "application/json"},
                ) as resp:
                    if resp.status == 200:
                        data = await resp.json()
                        # Accept both 0 and 1 as success (docs are inconsistent)
                        if data.get("code") in (0, 1):
                            # Try both messageId and msgId at various depths
                            d = data.get("data", {})
                            mid = (
                                d.get("messageId")
                                or d.get("msgId")
                                or d.get("messageInfo", {}).get("msgId")
                                or d.get("messageInfo", {}).get("messageId")
                            )

                            if mid:
                                msg_ids.append(str(mid))
                        else:
                            self.logger.error(f"send failed API error: {data}")
                    else:
                        body = await resp.text()
                        self.logger.error(f"send failed HTTP {resp.status}: {body}")
            except Exception as e:
                self.logger.error(f"send failed: {e}")

        return msg_ids if msg_ids else None


register("yunhu", YunhuConfig, YunhuDriver)
