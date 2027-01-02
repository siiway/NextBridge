# Rocket.Chat driver via Outgoing Webhook + REST API or Incoming Webhook.
#
# Receive: Rocket.Chat pushes events to an HTTP endpoint you expose via an
#          Outgoing Webhook integration.  Configure one in
#          Administration → Integrations → New → Outgoing Webhook:
#            Event Trigger : Message Sent
#            Channel       : (leave blank for all, or enter specific channels)
#            URLs          : http(s)://<host>:<global.http.port><listen_path>
#            Token         : (copy to webhook_token in config)
#
# Send (send_method = "api", default):
#          Uses the REST API (chat.postMessage / rooms.upload).
#          Supports per-message alias/avatar via rc_alias / rc_avatar rule keys.
#          File attachments are uploaded directly to the server.
#
# Send (send_method = "webhook"):
#          POSTs to a Rocket.Chat Incoming Webhook URL.
#          Supports per-message username/avatar via rc_alias / rc_avatar rule keys.
#          File attachments with a public URL are rendered inline via the
#          webhook attachments payload.  Byte-only attachments fall back to
#          text labels (incoming webhooks cannot upload files).
#
# Config keys (under rocketchat.<instance_id>):
#   send_method    – "api" (default) or "webhook"
#   server_url     – Full base URL of the RC server (required for send_method="api";
#                    also used for receive-side attachment downloads)
#   auth_token     – Personal access token  (required for send_method="api")
#   user_id        – Bot account user ID    (required for send_method="api")
#   webhook_url    – Incoming Webhook URL   (required for send_method="webhook")
#   listen_path    – HTTP path for the outgoing webhook listener (default: "/rocketchat/webhook")
#   webhook_secret – Optional secret appended as an extra path segment
#                    (host:port/<listen_path>/<webhook_secret>). Omitted when unset.
#   webhook_token  – Outgoing webhook token for request verification (recommended)
#   max_file_size  – Max bytes per attachment when sending (default: 50 MB)
#
# Rule channel keys:
#   room_id – Rocket.Chat room ID  (required for send_method="api")
#             e.g. "GENERAL" or the _id from /api/v1/channels.info?roomName=general
#
# Per-message identity (add to the rule's msg block):
#   rc_alias  – Display name override  (e.g. "{user}")
#   rc_avatar – Avatar URL override    (e.g. "{user_avatar}", must be HTTPS)

from __future__ import annotations

from typing import Any

import json
from drivers.registry import register
import asyncio

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, model_validator

import services.media as media
from services.message import Attachment, NormalizedMessage
from services.config_schema import _DriverConfig
from services.config import get_proxy, UNSET
from services.util import LRUDict
from drivers import BaseDriver, DriverMeta, channel_field


# Third-party libraries are imported inside RocketChatDriver.__init__ so this module can be
# imported (e.g. for CLI hook discovery) without them.
aiohttp: Any = None
ProxyConnector: Any = None


class RocketChatConfig(_DriverConfig):
    send_method: str = "api"  # "api" or "webhook"
    # API send mode (and receive attachment downloads)
    server_url: str = ""
    auth_token: str = ""
    user_id: str = ""
    # Webhook send mode
    webhook_url: str = ""
    # Listener (receive side)
    listen_path: str = "/rocketchat/webhook"
    webhook_secret: str = ""
    webhook_token: str = ""
    max_file_size: int = 50 * 1024 * 1024
    proxy: str | None = UNSET

    @model_validator(mode="after")
    def _check_send_config(self) -> "RocketChatConfig":
        if self.send_method == "api":
            if not self.server_url or not self.auth_token or not self.user_id:
                raise ValueError(
                    "send_method='api' requires server_url, auth_token, and user_id"
                )
        elif self.send_method == "webhook":
            if not self.webhook_url:
                raise ValueError("send_method='webhook' requires webhook_url")
        else:
            raise ValueError("send_method must be 'api' or 'webhook'")
        return self


class RocketChatChannel(BaseModel):
    room_id: str = channel_field("房间 ID", "Room ID", "GENERAL")


class RocketChatDriver(BaseDriver[RocketChatConfig]):
    meta = DriverMeta(
        platform="rocketchat",
        display_name="Rocket.Chat",
        channel_model=RocketChatChannel,
    )

    def __init__(self, instance_id: str, config: RocketChatConfig, bridge):
        super().__init__(instance_id, config, bridge)
        global aiohttp, ProxyConnector
        import aiohttp
        from aiohttp_socks import ProxyConnector

        self._session: aiohttp.ClientSession | None = None
        self._username_cache: LRUDict[str, str] = LRUDict(maxsize=1000)
        self._proxy = get_proxy(config.proxy)
        self._msg_queue: asyncio.Queue = asyncio.Queue()
        self._msg_worker_task: asyncio.Task | None = None

    # ------------------------------------------------------------------
    # Lifecycle
    # ------------------------------------------------------------------

    async def start(self):
        if self._proxy:
            connector = ProxyConnector.from_url(self._proxy, rdns=True)
            self.logger.info(
                f"Rocket.Chat [{self.instance_id}] use proxy {self._proxy}"
            )
        else:
            connector = aiohttp.TCPConnector(ssl=True)

        self._session = aiohttp.ClientSession(connector=connector)
        self.bridge.register_sender(self.instance_id, self.send)

        route_path, log_path = self.webhook_route(
            self.config.listen_path, self.config.webhook_secret
        )
        app = FastAPI()
        app.add_api_route(route_path, self._handle_webhook, methods=["POST"])
        if self.http_server is None:
            self.logger.error(
                f"Rocket.Chat [{self.instance_id}] shared HTTP server unavailable"
            )
            return
        self.http_server.mount(self.instance_id, self.config.listen_path, app)
        self.logger.info(
            f"Rocket.Chat [{self.instance_id}] webhook mounted at {log_path} "
            f"(send_method={self.config.send_method})"
        )
        if self._msg_worker_task is None or self._msg_worker_task.done():
            self._msg_worker_task = asyncio.create_task(self._msg_worker())
        try:
            await asyncio.Event().wait()
        finally:
            await self._session.close()
            self._session = None

    @property
    def _auth_headers(self) -> dict:
        return {
            "X-Auth-Token": self.config.auth_token,
            "X-User-Id": self.config.user_id,
        }

    # ------------------------------------------------------------------
    # Receive
    # ------------------------------------------------------------------

    async def _handle_webhook(self, request: Request) -> JSONResponse:
        try:
            body = await request.json()
        except json.JSONDecodeError:
            return JSONResponse({"error": "bad request"}, status_code=400)
        except Exception:
            return JSONResponse({"error": "receive body failed"}, status_code=500)

        if self.config.webhook_token:
            if body.get("token", "") != self.config.webhook_token:
                self.logger.warning(
                    f"Rocket.Chat [{self.instance_id}] webhook token mismatch"
                )
                return JSONResponse({"error": "forbidden"}, status_code=403)

        sender_id: str = body.get("user_id", "")
        if sender_id == self.config.user_id:
            return JSONResponse({})

        text: str = body.get("text", "").strip()
        room_id: str = body.get("channel_id") or body.get("rid", "")
        username: str = body.get("user_name", "")
        avatar: str = body.get("user_avatar", "")
        server: str = self.config.server_url.rstrip("/")

        mentions = []
        raw_mentions = body.get("mentions", [])
        for m in raw_mentions:
            uid = m.get("_id")
            uname = m.get("username")
            if uid and uname:
                mentions.append({"id": uid, "name": uname})

        attachments: list[Attachment] = []
        for att_raw in body.get("attachments") or []:
            att = await self._parse_attachment(
                att_raw, server, self.config.max_file_size
            )
            if att is not None:
                attachments.append(att)

        if not text and not attachments:
            return JSONResponse({})

        normalized = NormalizedMessage(
            platform="rocketchat",
            instance_id=self.instance_id,
            channel={"room_id": room_id},
            nickname=username,
            user_id=sender_id,
            user_avatar=avatar,
            text=text,
            attachments=attachments,
            mentions=mentions,
            source_proxy=self._media_proxy,
            username=username,
        )
        self._msg_queue.put_nowait(normalized)
        return JSONResponse({})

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

    async def _parse_attachment(
        self, att_raw: dict, server: str, max_size: int
    ) -> Attachment | None:
        title = att_raw.get("title") or att_raw.get("description") or "attachment"
        image_url = att_raw.get("image_url", "")
        video_url = att_raw.get("video_url", "")
        audio_url = att_raw.get("audio_url", "")
        title_link = att_raw.get("title_link", "")

        if image_url:
            raw_url, att_type = image_url, "image"
        elif video_url:
            raw_url, att_type = video_url, "video"
        elif audio_url:
            raw_url, att_type = audio_url, "voice"
        elif title_link:
            raw_url, att_type = title_link, "file"
        else:
            return None

        url = raw_url if raw_url.startswith("http") else f"{server}{raw_url}"

        # Download with bot credentials when available (RC files require auth)
        if self._session is None or not self.config.auth_token:
            return Attachment(type=att_type, url=url, name=title, size=-1, data=None)

        try:
            async with self._session.get(url, headers=self._auth_headers) as resp:
                if resp.status != 200:
                    return Attachment(
                        type=att_type, url=url, name=title, size=-1, data=None
                    )
                data = await resp.read()
                if len(data) > max_size:
                    self.logger.debug(
                        f"Rocket.Chat [{self.instance_id}] attachment "
                        f"{title!r} exceeds size limit, skipping data"
                    )
                    return Attachment(
                        type=att_type, url=url, name=title, size=len(data), data=None
                    )
                return Attachment(
                    type=att_type, url="", name=title, size=len(data), data=data
                )
        except Exception as e:
            self.logger.warning(
                f"Rocket.Chat [{self.instance_id}] attachment download failed: {e}"
            )
            return Attachment(type=att_type, url=url, name=title, size=-1, data=None)

    async def _get_username(self, user_id: str, server: str) -> str:
        if user_id in self._username_cache:
            return self._username_cache[user_id]
        if self._session is None or not self.config.auth_token:
            return ""

        username = ""
        try:
            async with self._session.get(
                f"{server}/api/v1/users.info",
                params={"userId": user_id},
                headers=self._auth_headers,
            ) as resp:
                if resp.status == 200:
                    data = await resp.json()
                    u = data.get("user", {})
                    username = u.get("username", "")
        except Exception:
            self.logger.opt(exception=True).debug(
                f"Rocket.Chat [{self.instance_id}] get username for userid {user_id} failed"
            )

        if username:
            self._username_cache[user_id] = username
        return username

    # ------------------------------------------------------------------
    # Send — dispatcher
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
                f"Rocket.Chat [{self.instance_id}] send: driver not started"
            )
            return

        alias = kwargs.get("rc_alias", "")
        av_url = kwargs.get("rc_avatar", "")
        avatar = av_url if (av_url and av_url.startswith("https://")) else ""
        server = self.config.server_url.rstrip("/")

        # Handle mentions: replace @Name with @username
        mentions = kwargs.get("mentions", [])
        for m in mentions:
            username = await self._get_username(m["id"], server)
            if username:
                text = text.replace(f"@{m['name']}", f"@{username}")

        if self.config.send_method == "webhook":
            await self._send_webhook(text, attachments, alias, avatar, reply_to_id)
        else:
            room_id = channel.get("room_id", "")
            if not room_id:
                self.logger.warning(
                    f"Rocket.Chat [{self.instance_id}] send: "
                    f"no room_id in channel {channel}"
                )
                return
            server = self.config.server_url.rstrip("/")
            source_proxy = self._source_proxy_from_kwargs(kwargs)
            await self._send_api(
                server,
                room_id,
                text,
                attachments,
                alias,
                avatar,
                source_proxy,
                reply_to_id,
            )

    # ------------------------------------------------------------------
    # Send — API mode
    # ------------------------------------------------------------------

    async def _send_api(
        self,
        server: str,
        room_id: str,
        text: str,
        attachments: list[Attachment] | None,
        alias: str,
        avatar: str,
        source_proxy: str | None,
        reply_to_id: str | None = None,
    ) -> None:
        if text.strip():
            await self._api_post_message(
                server, room_id, text, alias, avatar, reply_to_id
            )

        for att in attachments or []:
            if not att.url and att.data is None:
                continue
            result = await media.fetch_attachment(
                att, self.config.max_file_size, source_proxy
            )
            if not result:
                label = att.name or att.url or ""
                await self._api_post_message(
                    server,
                    room_id,
                    f"[{att.type.capitalize()}: {label}]",
                    alias,
                    avatar,
                    reply_to_id,
                )
                continue
            data_bytes, mime = result
            fname = media.filename_for(att.name, mime)
            await self._api_upload_file(
                server, room_id, data_bytes, fname, mime, reply_to_id
            )

    async def _api_post_message(
        self,
        server: str,
        room_id: str,
        text: str,
        alias: str = "",
        avatar: str = "",
        reply_to_id: str | None = None,
    ) -> None:
        if self._session is None:
            self.logger.warning(
                f"Rocket.Chat [{self.instance_id}] _send_message: session not started"
            )
            return
        payload: dict = {"roomId": room_id, "text": text}
        if reply_to_id:
            payload["tmid"] = reply_to_id
        if alias:
            payload["alias"] = alias
        if avatar:
            payload["avatar"] = avatar
        try:
            async with self._session.post(
                f"{server}/api/v1/chat.postMessage",
                json=payload,
                headers=self._auth_headers,
            ) as resp:
                if resp.status not in (200, 201):
                    body = await resp.text()
                    self.logger.error(
                        f"Rocket.Chat [{self.instance_id}] post failed "
                        f"HTTP {resp.status}: {body[:200]}"
                    )
        except Exception as e:
            self.logger.error(f"Rocket.Chat [{self.instance_id}] post error: {e}")

    async def _api_upload_file(
        self,
        server: str,
        room_id: str,
        data: bytes,
        fname: str,
        mime: str,
        reply_to_id: str | None = None,
    ) -> None:
        if self._session is None:
            self.logger.warning(
                f"Rocket.Chat [{self.instance_id}] _api_upload_file: session not started"
            )
            return
        form = aiohttp.FormData()
        if reply_to_id:
            form.add_field("tmid", reply_to_id)
        form.add_field("file", data, filename=fname, content_type=mime)
        try:
            async with self._session.post(
                f"{server}/api/v1/rooms.upload/{room_id}",
                data=form,
                headers=self._auth_headers,
            ) as resp:
                if resp.status not in (200, 201):
                    body = await resp.text()
                    self.logger.error(
                        f"Rocket.Chat [{self.instance_id}] file upload failed "
                        f"HTTP {resp.status}: {body[:200]}"
                    )
        except Exception as e:
            self.logger.error(
                f"Rocket.Chat [{self.instance_id}] file upload error: {e}"
            )

    # ------------------------------------------------------------------
    # Send — Webhook mode
    # ------------------------------------------------------------------

    async def _send_webhook(
        self,
        text: str,
        attachments: list[Attachment] | None,
        username: str,
        icon_url: str,
        reply_to_id: str | None = None,
    ) -> None:
        if self._session is None:
            self.logger.warning(
                f"Rocket.Chat [{self.instance_id}] _send_webhook: session not started"
            )
            return

        # Build RC webhook attachment objects for each media item.
        # Incoming webhooks cannot upload bytes, so we use URL-based rendering
        # where possible and fall back to text labels for byte-only attachments.
        wh_attachments: list[dict] = []
        fallback_labels: list[str] = []

        for att in attachments or []:
            if not att.url and att.data is None:
                continue
            if att.url:
                entry: dict = {"title": att.name or att.url}
                if att.type == "image":
                    entry["image_url"] = att.url
                    entry["title_link"] = att.url
                else:
                    entry["title_link"] = att.url
                wh_attachments.append(entry)
            else:
                # bytes only, no URL — can't render via incoming webhook
                fallback_labels.append(
                    f"[{att.type.capitalize()}: {att.name or 'attachment'}]"
                )

        # Append byte-only fallback labels to the text body
        full_text = text
        if fallback_labels:
            suffix = "\n".join(fallback_labels)
            full_text = f"{full_text}\n{suffix}" if full_text else suffix

        if not full_text.strip() and not wh_attachments:
            return

        payload: dict = {}
        if full_text.strip():
            payload["text"] = full_text
        if username:
            payload["username"] = username
        if icon_url:
            payload["icon_url"] = icon_url
        if wh_attachments:
            payload["attachments"] = wh_attachments
        if reply_to_id:
            payload["tmid"] = reply_to_id

        try:
            async with self._session.post(
                self.config.webhook_url, json=payload
            ) as resp:
                if resp.status not in (200, 201):
                    body = await resp.text()
                    self.logger.error(
                        f"Rocket.Chat [{self.instance_id}] webhook post failed "
                        f"HTTP {resp.status}: {body[:200]}"
                    )
        except Exception as e:
            self.logger.error(
                f"Rocket.Chat [{self.instance_id}] webhook post error: {e}"
            )


register("rocketchat", RocketChatConfig, RocketChatDriver)
