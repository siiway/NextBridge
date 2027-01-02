# Feishu / Lark driver via lark-oapi.
#
# Receive (two modes, controlled by use_long_connection):
#
#   Long connection / WebSocket (default, use_long_connection = true):
#     Feishu pushes events to an HTTP endpoint you expose.
#     This driver starts an aiohttp server on a configurable port.
#     Set that URL in the Feishu developer console under
#     "Event Subscriptions" → "Request URL".
#
#   Long connection / WebSocket (use_long_connection = true):
#     The driver establishes a persistent outbound WebSocket connection
#     to Feishu's servers; no public HTTP endpoint is required.
#     Enable this mode in the Feishu developer console under
#     "Event Subscriptions" → "Use long connection to receive events".
#
# Send: uses the Feishu IM v1 create-message API.
#
# Config keys (under feishu.<instance_id>):
#   app_id               – Feishu app ID  (required)
#   app_secret           – Feishu app secret  (required)
#   use_long_connection  – true = WebSocket mode; false = HTTP webhook mode  (default: true)
#   verification_token   – Event verification token  (HTTP mode only)
#   encrypt_key          – Event encryption key  (HTTP mode; leave "" to disable)
#   listen_path          – HTTP path for events    (HTTP mode; default: "/event")
#   webhook_secret       – Optional secret appended as an extra path segment
#                          (host:port/<listen_path>/<webhook_secret>); omitted when unset
#
# Rule channel keys:
#   chat_id – Feishu open chat ID, e.g. "oc_xxxxxxxxxxxxxxxxxx"

from __future__ import annotations

import asyncio
import io
import json
import logging
import re
import threading
from typing import Any

from fastapi import FastAPI, Request, Response
from pydantic import BaseModel

from drivers import BaseDriver, DriverMeta, channel_field
from drivers.registry import register
import services.logger as log
from services import media
from services.config_schema import _DriverConfig
from services.message_format import apply_rich_header
from services.message import Attachment, NormalizedMessage
from services.util import LRUDict

# lark-oapi is imported inside FeishuDriver.__init__ so this module can be
# imported (e.g. for CLI hook discovery) without it.
lark: Any = None
GetUserRequest: Any = None
CreateFileRequest: Any = None
CreateFileRequestBody: Any = None
CreateImageRequest: Any = None
CreateImageRequestBody: Any = None
CreateMessageRequest: Any = None
CreateMessageRequestBody: Any = None
GetMessageResourceRequest: Any = None
ReplyMessageRequest: Any = None
ReplyMessageRequestBody: Any = None


class FeishuConfig(_DriverConfig):
    app_id: str
    app_secret: str
    use_long_connection: bool = True
    verification_token: str = ""
    encrypt_key: str = ""
    listen_path: str = "/event"
    webhook_secret: str = ""
    max_file_size: int = 50 * 1024 * 1024


_WSS_URL_RE = re.compile(r"wss://\S+")


class _LarkLogBridge(logging.Handler):
    """Forwards lark-oapi WS logs to the system logger, masking wss:// URLs."""

    def __init__(self, instance_id: str):
        self.instance_id = instance_id
        self.logger = log.get_logger(f"[{instance_id}]", instance=True)
        super().__init__()

    def emit(self, record: logging.LogRecord) -> None:
        msg = _WSS_URL_RE.sub("wss://***", record.getMessage())
        if record.levelno >= logging.ERROR:
            self.logger.error(f"[WS] {msg}")
        elif record.levelno >= logging.WARNING:
            self.logger.warning(f"[WS] {msg}")
        elif record.levelno >= logging.INFO:
            self.logger.info(f"[WS] {msg}")
        else:
            self.logger.debug(f"[WS] {msg}")


class FeishuChannel(BaseModel):
    chat_id: str = channel_field("群聊 ID", "Chat ID", "oc_xxxxxxxx")


class FeishuDriver(BaseDriver[FeishuConfig]):
    meta = DriverMeta(
        platform="feishu",
        display_name="Feishu / Lark",
        names={"zh": "飞书 / Lark"},
        channel_model=FeishuChannel,
    )

    def __init__(self, instance_id: str, config: FeishuConfig, bridge):
        super().__init__(instance_id, config, bridge)
        global lark
        global GetUserRequest
        global CreateFileRequest, CreateFileRequestBody
        global CreateImageRequest, CreateImageRequestBody
        global CreateMessageRequest, CreateMessageRequestBody
        global GetMessageResourceRequest
        global ReplyMessageRequest, ReplyMessageRequestBody
        import lark_oapi as lark
        from lark_oapi.api.contact.v3 import GetUserRequest
        from lark_oapi.api.im.v1 import (
            CreateFileRequest,
            CreateFileRequestBody,
            CreateImageRequest,
            CreateImageRequestBody,
            CreateMessageRequest,
            CreateMessageRequestBody,
            GetMessageResourceRequest,
            ReplyMessageRequest,
            ReplyMessageRequestBody,
        )

        self._client: lark.Client | None = None
        self._handler = None
        self._loop: asyncio.AbstractEventLoop | None = None
        # open_id → (display_name, avatar_url). Bounded LRU to prevent
        # unbounded growth over long uptimes.
        self._user_cache: LRUDict[str, tuple[str, str]] = LRUDict(maxsize=1000)

    # ------------------------------------------------------------------
    # Lifecycle
    # ------------------------------------------------------------------

    async def start(self):
        self.bridge.register_sender(self.instance_id, self.send)
        self._loop = asyncio.get_running_loop()

        # Client for outgoing API calls
        self._client = (
            lark.Client.builder()
            .app_id(self.config.app_id)
            .app_secret(self.config.app_secret)
            .build()
        )

        # Event dispatcher shared by both receive modes
        self._handler = (
            lark.EventDispatcherHandler.builder(
                self.config.verification_token,
                self.config.encrypt_key,
            )
            .register_p2_im_message_receive_v1(self._on_message_event)
            .build()
        )

        if self.config.use_long_connection:
            await self._start_long_connection()
        else:
            await self._start_http_server()

    # ------------------------------------------------------------------
    # Receive — long connection (WebSocket) mode
    # ------------------------------------------------------------------

    async def _start_long_connection(self) -> None:
        app_id = self.config.app_id
        app_secret = self.config.app_secret
        handler = self._handler
        if handler is None:
            self.logger.warning(
                f"Feishu [{self.instance_id}] _start_long_connection: handler not started"
            )
            return
        instance_id = self.instance_id

        def _ws_thread() -> None:
            # Give the ws client its own event loop so it does not conflict
            # with the main asyncio loop that already runs the bridge.
            import lark_oapi.ws.client as _ws_mod

            thread_loop = asyncio.new_event_loop()
            asyncio.set_event_loop(thread_loop)
            _ws_mod.loop = thread_loop  # patch module-level loop reference

            # Redirect the lark-oapi "Lark" logger to the system self.logger.
            lark_logger = logging.getLogger("Lark")
            lark_logger.handlers.clear()
            lark_logger.addHandler(_LarkLogBridge(self.instance_id))
            lark_logger.propagate = False

            ws_client = lark.ws.Client(
                app_id,
                app_secret,
                event_handler=handler,
                auto_reconnect=True,
            )
            self.logger.info(
                f"Feishu [{instance_id}] WebSocket long connection starting"
            )
            try:
                ws_client.start()  # blocks until permanently disconnected
            except Exception as e:
                self.logger.error(f"Feishu [{instance_id}] WebSocket error: {e}")

        t = threading.Thread(
            target=_ws_thread,
            name=f"feishu-ws-{instance_id}",
            daemon=True,
        )
        t.start()
        self.logger.info("WebSocket long connection thread started")
        # Block the coroutine so the driver stays alive (mirrors HTTP mode).
        await asyncio.Event().wait()

    # ------------------------------------------------------------------
    # Receive — HTTP webhook mode
    # ------------------------------------------------------------------

    async def _start_http_server(self) -> None:
        path = self.config.listen_path
        route_path, log_path = self.webhook_route(path, self.config.webhook_secret)

        app = FastAPI()
        app.add_api_route(route_path, self._handle_http, methods=["POST"])
        if self.http_server is None:
            self.logger.error("shared HTTP server unavailable")
            return

        self.http_server.mount(self.instance_id, path, app)
        self.logger.info(f"HTTP webhook mounted at {log_path}")

        await asyncio.Event().wait()

    async def _handle_http(self, request: Request) -> Response:
        if self._handler is None:
            self.logger.warning(
                f"Feishu [{self.instance_id}] _handle_http: handler not started"
            )
            return Response(status_code=503)
        handler = self._handler
        body = await request.body()
        # Create RawRequest with correct parameter names for lark-oapi
        raw_req = lark.RawRequest()
        raw_req.uri = request.url.path
        raw_req.headers = dict(request.headers)
        raw_req.body = body

        # lark-oapi's do() is synchronous; run in thread pool to avoid blocking
        loop = asyncio.get_running_loop()
        resp = await loop.run_in_executor(None, lambda: handler.do(raw_req))
        return Response(
            content=resp.content,
            status_code=resp.status_code or 200,
            media_type=getattr(resp, "content_type", "application/json")
            or "application/json",
        )

    # ------------------------------------------------------------------
    # Receive — event layer (called from executor thread by lark-oapi)
    # ------------------------------------------------------------------

    def _fetch_user_info(self, open_id: str) -> tuple[str, str]:
        """Return (display_name, avatar_url) for an open_id, using a local cache.

        Falls back to (open_id, "") if the contact API call fails (e.g. missing
        contact:contact.base:readonly scope).
        """
        if open_id in self._user_cache:
            return self._user_cache[open_id]

        if self._client is None:
            self.logger.warning(
                f"Feishu [{self.instance_id}] _fetch_user_info: client not started"
            )
            return (open_id, "")
        client = self._client
        if client.contact is None:
            self.logger.warning(
                f"Feishu [{self.instance_id}] _fetch_user_info: contact api unavailable"
            )
            return (open_id, "")
        name, avatar = open_id, ""
        try:
            req = (
                GetUserRequest.builder()
                .user_id_type("open_id")
                .user_id(open_id)
                .build()
            )
            resp = client.contact.v3.user.get(req)
            if resp.success() and resp.data and resp.data.user:
                u = resp.data.user
                name = u.name or open_id
                avatar = (u.avatar.avatar_72 if u.avatar else "") or ""
            else:
                self.logger.info(
                    f"user info fetch failed for "
                    f"{open_id}: code={resp.code} msg={resp.msg}"
                )
        except Exception as e:
            self.logger.info(f"user info fetch error: {e}")

        self._user_cache[open_id] = (name, avatar)
        return name, avatar

    def _parse_post(self, content: dict) -> str:
        """Parse Feishu 'post' (rich text) content into plain text."""
        title = content.get("title", "")
        lines = []
        if title:
            lines.append(title)

        post_content = content.get("content", [])
        for segment_list in post_content:
            seg_text = ""
            for seg in segment_list:
                tag = seg.get("tag")
                match tag:
                    case "text":
                        seg_text += seg.get("text", "")
                    case "at":
                        user_name = seg.get("user_name", "User")
                        seg_text += f"@{user_name}"
                    case "a":
                        href = seg.get("href", "")
                        text = seg.get("text", "")
                        seg_text += f"[{text}]({href})" if text else href
            if seg_text:
                lines.append(seg_text)

        return "\n".join(lines).strip()

    def _download_resource(
        self, message_id: str, file_key: str, resource_type: str
    ) -> bytes | None:
        """Download a message resource (image/file) from Feishu."""
        if self._client is None:
            self.logger.warning(
                f"Feishu [{self.instance_id}] _download_resource: client not started"
            )
            return None
        client = self._client
        if client.im is None:
            self.logger.warning(
                f"Feishu [{self.instance_id}] _download_resource: im api unavailable"
            )
            return None
        try:
            req = (
                GetMessageResourceRequest.builder()
                .message_id(message_id)
                .file_key(file_key)
                .type(resource_type)
                .build()
            )
            resp = client.im.v1.message_resource.get(req)
            if resp.success() and resp.file is not None:
                return resp.file.read()
            self.logger.error(
                f"resource download failed: code={resp.code} msg={resp.msg}"
            )
        except Exception as e:
            self.logger.error(f"resource download error: {e}")
        return None

    def _on_message_event(self, data) -> None:
        """Synchronous callback invoked by lark-oapi inside the executor thread."""
        try:
            event = data.event
            msg = event.message
            sender = event.sender

            mtype = msg.message_type
            content_json = json.loads(msg.content)
            text = ""
            attachments = []
            mentions = []

            match mtype:
                case "text":
                    text = content_json.get("text", "").strip()
                    # Replace mentions placeholders like @_user_1 with @DisplayName
                    if hasattr(msg, "mentions") and msg.mentions:
                        for m in msg.mentions:
                            if m.key and m.name:
                                text = text.replace(m.key, f"@{m.name}")
                                mentions.append({"id": m.id, "name": m.name})
                case "post":
                    text = self._parse_post(content_json)
                case "image":
                    image_key = content_json.get("image_key")
                    if image_key:
                        data_bytes = self._download_resource(
                            msg.message_id, image_key, "image"
                        )
                        if data_bytes:
                            attachments.append(
                                Attachment(
                                    type="image",
                                    url="",
                                    data=data_bytes,
                                    name=f"{image_key}.png",
                                )
                            )
                case "file" | "audio" | "video" | "sticker":
                    file_key = content_json.get("file_key")
                    file_name = content_json.get("file_name", f"{mtype}_attachment")
                    if file_key:
                        data_bytes = self._download_resource(
                            msg.message_id, file_key, "file"
                        )
                        if data_bytes:
                            att_type = "image" if mtype == "sticker" else mtype
                            attachments.append(
                                Attachment(
                                    type=att_type,
                                    url="",
                                    data=data_bytes,
                                    name=file_name,
                                )
                            )

            if not text and not attachments:
                return

            chat_id = msg.chat_id
            open_id = sender.sender_id.open_id if sender and sender.sender_id else ""

            display_name, avatar = (
                self._fetch_user_info(open_id) if open_id else (open_id, "")
            )

            normalized = NormalizedMessage(
                platform="feishu",
                instance_id=self.instance_id,
                channel={"chat_id": chat_id},
                nickname=display_name,
                user_id=open_id,
                user_avatar=avatar,
                text=text,
                attachments=attachments,
                message_id=msg.message_id,
                reply_parent=msg.parent_id,
                mentions=mentions,
                is_dm=msg.chat_type == "p2p",
            )

            if self._loop:
                asyncio.run_coroutine_threadsafe(
                    self.bridge.on_message(normalized), self._loop
                )
        except Exception as e:
            self.logger.error(f"event parse error: {e}")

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
        if self._client is None:
            self.logger.warning("send: driver not started")
            return None

        reply_to_id = kwargs.get("reply_to_id")
        msg_ids = []

        rich_header = kwargs.get("rich_header")
        if rich_header:
            text = apply_rich_header(text, rich_header, style="plain")

        # Handle mentions in outgoing text
        mentions = kwargs.get("mentions", [])
        for m in mentions:
            # Feishu mention format: <at user_id="ou_xxxxxx"></at>
            text = text.replace(f"@{m['name']}", f'<at user_id="{m["id"]}"></at>')

        if text.strip():
            mid = await self._send_feishu_msg(
                chat_id, "text", json.dumps({"text": text}), reply_to_id
            )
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
                mid = await self._send_feishu_msg(
                    chat_id,
                    "text",
                    json.dumps({"text": f"[{att.type.capitalize()}: {label}]"}),
                    reply_to_id,
                )
                if mid:
                    msg_ids.append(mid)
                continue

            data_bytes, mime = result
            fname = media.filename_for(att.name, mime)

            if mime.startswith("image/"):
                key = await self._upload_image(data_bytes)
                if key:
                    mid = await self._send_feishu_msg(
                        chat_id, "image", json.dumps({"image_key": key}), reply_to_id
                    )
                    if mid:
                        msg_ids.append(mid)
                else:
                    mid = await self._send_feishu_msg(
                        chat_id,
                        "text",
                        json.dumps({"text": f"[Image: {fname}]"}),
                        reply_to_id,
                    )
                    if mid:
                        msg_ids.append(mid)
            else:
                key = await self._upload_file(data_bytes, fname)
                if key:
                    mid = await self._send_feishu_msg(
                        chat_id, "file", json.dumps({"file_key": key}), reply_to_id
                    )
                    if mid:
                        msg_ids.append(mid)
                else:
                    mid = await self._send_feishu_msg(
                        chat_id,
                        "text",
                        json.dumps({"text": f"[{att.type.capitalize()}: {fname}]"}),
                        reply_to_id,
                    )
                    if mid:
                        msg_ids.append(mid)

        return msg_ids if msg_ids else None

    async def _send_feishu_msg(
        self, chat_id: str, msg_type: str, content: str, reply_to_id: str | None = None
    ) -> str | None:
        if self._client is None:
            self.logger.warning(
                f"Feishu [{self.instance_id}] _send_feishu_msg: client not started"
            )
            return None
        if self._client.im is None:
            self.logger.warning(
                f"Feishu [{self.instance_id}] _send_feishu_msg: im api unavailable"
            )
            return None
        im = self._client.im

        loop = asyncio.get_running_loop()
        try:
            if reply_to_id:
                reply_req = (
                    ReplyMessageRequest.builder()
                    .message_id(reply_to_id)
                    .request_body(
                        ReplyMessageRequestBody.builder()
                        .msg_type(msg_type)
                        .content(content)
                        .build()
                    )
                    .build()
                )
                resp = await loop.run_in_executor(
                    None, lambda: im.v1.message.reply(reply_req)
                )
            else:
                create_req = (
                    CreateMessageRequest.builder()
                    .receive_id_type("chat_id")
                    .request_body(
                        CreateMessageRequestBody.builder()
                        .receive_id(chat_id)
                        .msg_type(msg_type)
                        .content(content)
                        .build()
                    )
                    .build()
                )
                resp = await loop.run_in_executor(
                    None, lambda: im.v1.message.create(create_req)
                )

            if resp.success() and resp.data is not None:
                return resp.data.message_id

            self.logger.error(f"send failed: code={resp.code} msg={resp.msg}")
        except Exception as e:
            self.logger.error(f"send error: {e}")
        return None

    async def _upload_image(self, data: bytes) -> str | None:
        if self._client is None:
            self.logger.warning(
                f"Feishu [{self.instance_id}] _upload_image: client not started"
            )
            return None
        if self._client.im is None:
            self.logger.warning(
                f"Feishu [{self.instance_id}] _upload_image: im api unavailable"
            )
            return None
        im = self._client.im
        body = (
            CreateImageRequestBody.builder()
            .image_type("message")
            .image(io.BytesIO(data))
            .build()
        )
        req = CreateImageRequest.builder().request_body(body).build()
        loop = asyncio.get_running_loop()
        try:
            resp = await loop.run_in_executor(None, lambda: im.v1.image.create(req))
            if resp.success() and resp.data is not None:
                return resp.data.image_key
            self.logger.error(f"image upload failed: code={resp.code} msg={resp.msg}")
        except Exception as e:
            self.logger.error(f"image upload error: {e}")
        return None

    async def _upload_file(self, data: bytes, fname: str) -> str | None:
        if self._client is None:
            self.logger.warning(
                f"Feishu [{self.instance_id}] _upload_file: client not started"
            )
            return None
        if self._client.im is None:
            self.logger.warning(
                f"Feishu [{self.instance_id}] _upload_file: im api unavailable"
            )
            return None
        im = self._client.im
        body = (
            CreateFileRequestBody.builder()
            .file_type("stream")
            .file_name(fname)
            .file(io.BytesIO(data))
            .build()
        )
        req = CreateFileRequest.builder().request_body(body).build()
        loop = asyncio.get_running_loop()
        try:
            resp = await loop.run_in_executor(None, lambda: im.v1.file.create(req))
            if resp.success() and resp.data is not None:
                return resp.data.file_key
            self.logger.error(f"file upload failed: code={resp.code} msg={resp.msg}")
        except Exception as e:
            self.logger.error(f"file upload error: {e}")
        return None


register("feishu", FeishuConfig, FeishuDriver)
