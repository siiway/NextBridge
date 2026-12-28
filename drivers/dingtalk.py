# DingTalk driver via alibabacloud-dingtalk.
#
# Receive: DingTalk pushes events to an HTTP endpoint you expose (outgoing
#          robot webhook).  This driver starts an aiohttp server on a
#          configurable port.  Set the URL in the DingTalk developer console
#          under your bot's "Message Receive Mode" → "HTTP Mode".
#
# Send: uses the DingTalk Robot v1.0 org_group_send API, authenticated via
#       an OAuth 2.0 access token that is cached and auto-refreshed.
#
# Config keys (under dingtalk.<instance_id>):
#   app_key        – DingTalk app key   (required)
#   app_secret     – DingTalk app secret (required)
#   robot_code     – Bot robot code     (required for sending)
#   signing_secret – Webhook signing secret (optional; skips verify if absent)
#   listen_path    – HTTP path          (default: "/dingtalk/event")
#   webhook_secret – Optional secret appended as an extra path segment
#                    (host:port/<listen_path>/<webhook_secret>); omitted when unset
#
# Rule channel keys:
#   open_conversation_id – DingTalk open conversation ID
#                          (from the "openConversationId" field in incoming
#                           webhook events, or from the DingTalk developer
#                           console for the group)

from __future__ import annotations

from drivers.registry import register
import asyncio
import base64
import hashlib
import hmac
import json
import time
from typing import Any

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

import services.media as media
from services.message import Attachment, NormalizedMessage
from services.config_schema import _DriverConfig
from services.db import msg_db
from services.message_format import apply_rich_header
from drivers import BaseDriver, DriverMeta, channel_field

# Third-party SDKs are imported inside DingTalkDriver.__init__ so this module can
# be imported (e.g. for CLI hook discovery) without them.
aiohttp: Any = None
open_api_models: Any = None
util_models: Any = None
OAuthClient: Any = None
oauth_models: Any = None
RobotClient: Any = None
robot_models: Any = None

_UPLOAD_URL = "https://api.dingtalk.com/v1.0/robot/messageFiles/upload"


class DingTalkConfig(_DriverConfig):
    app_key: str
    app_secret: str
    robot_code: str
    signing_secret: str = ""
    listen_path: str = "/dingtalk/event"
    webhook_secret: str = ""
    max_file_size: int = 20 * 1024 * 1024


_DINGTALK_ENDPOINT = "api.dingtalk.com"


class DingTalkChannel(BaseModel):
    open_conversation_id: str = channel_field(
        "会话 ID", "Open Conversation ID", "cidxxxxxxxx"
    )


class DingTalkDriver(BaseDriver[DingTalkConfig]):
    meta = DriverMeta(
        platform="dingtalk",
        display_name="DingTalk",
        names={"zh": "钉钉"},
        channel_model=DingTalkChannel,
    )

    def __init__(self, instance_id: str, config: DingTalkConfig, bridge):
        super().__init__(instance_id, config, bridge)
        global aiohttp
        global open_api_models, util_models
        global OAuthClient, oauth_models, RobotClient, robot_models
        import aiohttp
        from alibabacloud_tea_openapi import models as open_api_models
        from alibabacloud_tea_util import models as util_models
        from alibabacloud_dingtalk.oauth2_1_0.client import Client as OAuthClient
        from alibabacloud_dingtalk.oauth2_1_0 import models as oauth_models
        from alibabacloud_dingtalk.robot_1_0.client import Client as RobotClient
        from alibabacloud_dingtalk.robot_1_0 import models as robot_models

        self._oauth_client: OAuthClient | None = None
        self._robot_client: RobotClient | None = None
        self._session: aiohttp.ClientSession | None = None
        self._access_token: str = ""
        self._token_expires_at: float = 0.0

    # ------------------------------------------------------------------
    # Lifecycle
    # ------------------------------------------------------------------

    async def start(self):
        self.bridge.register_sender(self.instance_id, self.send)

        cfg = open_api_models.Config(endpoint=_DINGTALK_ENDPOINT)
        self._oauth_client = OAuthClient(cfg)
        self._robot_client = RobotClient(cfg)
        self._session = aiohttp.ClientSession()

        route_path, log_path = self.webhook_route(
            self.config.listen_path, self.config.webhook_secret
        )
        app = FastAPI()
        app.add_api_route(route_path, self._handle_http, methods=["POST"])
        if self.http_server is None:
            self.logger.error(
                f"DingTalk [{self.instance_id}] shared HTTP server unavailable"
            )
            return
        self.http_server.mount(self.instance_id, self.config.listen_path, app)
        self.logger.info(f"DingTalk [{self.instance_id}] webhook mounted at {log_path}")

        try:
            await asyncio.Event().wait()
        finally:
            await self._session.close()
            self._session = None

    # ------------------------------------------------------------------
    # Receive
    # ------------------------------------------------------------------

    async def _handle_http(self, request: Request) -> JSONResponse:
        try:
            body: dict = json.loads(await request.body())
        except json.JSONDecodeError:
            return JSONResponse({"message": "bad request"}, status_code=400)
        except Exception:
            return JSONResponse({"message": "receive failed"}, status_code=500)

        if self.config.signing_secret:
            ts = request.headers.get("timestamp", "")
            sig = request.headers.get("sign", "")
            match, err = _verify_sign(ts, self.config.signing_secret, sig)
            if not match:
                self.logger.warning(
                    f"DingTalk [{self.instance_id}] webhook signature mismatch: {err}"
                    if err
                    else ""
                )
                return JSONResponse({"message": "forbidden"}, status_code=403)

        if body.get("msgtype") != "text":
            return JSONResponse({})

        text = body.get("text", {}).get("content", "").strip()
        if not text:
            return JSONResponse({})

        # "openConversationId" is the API-usable ID; fall back to "conversationId"
        open_conv_id = body.get("openConversationId") or body.get("conversationId", "")
        sender_nick = body.get("senderNick", "")
        sender_id = body.get("senderId", "")

        mentions = []
        at_users = body.get("atUsers", [])
        for u in at_users:
            uid = u.get("dingtalkId")
            if uid:
                # DingTalk webhook doesn't always give the display name in atUsers
                # We might need to rely on the senderNick if it's a self-mention or lookup
                # For now, store ID. The bridge might know the name from previous messages.
                uname = msg_db().get_user_name(self.instance_id, uid)
                mentions.append({"id": uid, "name": uname or uid})

        msg = NormalizedMessage(
            platform="dingtalk",
            instance_id=self.instance_id,
            channel={"open_conversation_id": open_conv_id},
            nickname=sender_nick or sender_id,
            user_id=sender_id,
            user_avatar="",
            text=text,
            mentions=mentions,
        )
        await self.bridge.on_message(msg)
        return JSONResponse({})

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
        open_conv_id = channel.get("open_conversation_id")
        if not open_conv_id:
            self.logger.warning(
                f"DingTalk [{self.instance_id}] send: "
                f"no open_conversation_id in channel {channel}"
            )
            return

        rich_header = kwargs.get("rich_header")
        if rich_header:
            text = apply_rich_header(text, rich_header, style="plain")

        if reply_to_id:
            text = f"> [Reply]\n{text}"

        try:
            token = await self._get_access_token()
        except Exception:
            self.logger.exception("access token error")
            return

        # Handle mentions
        mentions = kwargs.get("mentions", [])
        at_uids = []
        for m in mentions:
            text = text.replace(f"@{m['name']}", f"@{m['id']}")
            at_uids.append(m["id"])

        if text.strip():
            # sampleText supports "at" field
            param: dict[str, Any] = {"content": text}
            if at_uids:
                param["at"] = {"atUserIds": at_uids}
            await self._send_org_msg(open_conv_id, token, "sampleText", param)

        source_proxy = self._source_proxy_from_kwargs(kwargs)

        for att in attachments or []:
            if not att.url and att.data is None:
                continue

            # Images with a public URL → sampleImageMsg (renders inline)
            if att.type == "image" and att.url:
                await self._send_org_msg(
                    open_conv_id, token, "sampleImageMsg", {"photoURL": att.url}
                )
                continue

            # All other attachments: download bytes and upload to DingTalk
            result = await media.fetch_attachment(
                att, self.config.max_file_size, source_proxy
            )
            if not result:
                label = att.name or att.url or ""
                await self._send_org_msg(
                    open_conv_id,
                    token,
                    "sampleText",
                    {"content": f"[{att.type.capitalize()}: {label}]"},
                )
                continue

            data_bytes, mime = result
            fname = media.filename_for(att.name, mime)
            media_type = "voice" if mime.startswith("audio/") else "file"
            media_id = await self._upload_media(
                token, data_bytes, fname, mime, media_type
            )

            if not media_id:
                label = att.name or fname
                await self._send_org_msg(
                    open_conv_id,
                    token,
                    "sampleText",
                    {"content": f"[{att.type.capitalize()}: {label}]"},
                )
                continue

            if media_type == "voice":
                await self._send_org_msg(
                    open_conv_id,
                    token,
                    "sampleAudio",
                    {"mediaId": media_id, "duration": "0"},
                )
            else:
                ext = fname.rsplit(".", 1)[-1].lower() if "." in fname else "bin"
                await self._send_org_msg(
                    open_conv_id,
                    token,
                    "sampleFile",
                    {"mediaId": media_id, "fileName": fname, "fileType": ext},
                )

    async def _send_org_msg(
        self, open_conv_id: str, token: str, msg_key: str, msg_param: dict
    ) -> None:
        assert self._robot_client is not None
        robot_client = self._robot_client
        headers = robot_models.OrgGroupSendHeaders(x_acs_dingtalk_access_token=token)
        req = robot_models.OrgGroupSendRequest(
            robot_code=self.config.robot_code,
            open_conversation_id=open_conv_id,
            msg_key=msg_key,
            msg_param=json.dumps(msg_param),
        )
        loop = asyncio.get_running_loop()
        try:
            await loop.run_in_executor(
                None,
                lambda: robot_client.org_group_send_with_options(
                    req, headers, util_models.RuntimeOptions()
                ),
            )
        except Exception:
            self.logger.exception(
                f"DingTalk [{self.instance_id}] send failed (msg {msg_key})"
            )

    async def _upload_media(
        self,
        token: str,
        data: bytes,
        fname: str,
        mime: str,
        media_type: str,
    ) -> str | None:
        if self._session is None:
            return None
        form = aiohttp.FormData()
        form.add_field("robotCode", self.config.robot_code)
        form.add_field("mediaType", media_type)
        form.add_field("file", data, filename=fname, content_type=mime)
        try:
            async with self._session.post(
                _UPLOAD_URL,
                data=form,
                headers={"x-acs-dingtalk-access-token": token},
            ) as resp:
                if resp.status == 200:
                    js = await resp.json(content_type=None)
                    return js.get("mediaId")
                body = await resp.text()
                self.logger.error(
                    f"DingTalk [{self.instance_id}] media upload failed "
                    f"HTTP {resp.status}: {body[:200]}"
                )
        except Exception:
            self.logger.exception("media upload error")
        return None

    # ------------------------------------------------------------------
    # Token management
    # ------------------------------------------------------------------

    async def _get_access_token(self) -> str:
        if time.monotonic() < self._token_expires_at - 60:
            return self._access_token

        assert self._oauth_client is not None
        oauth_client = self._oauth_client
        req = oauth_models.GetAccessTokenRequest(
            app_key=self.config.app_key,
            app_secret=self.config.app_secret,
        )
        loop = asyncio.get_running_loop()
        resp = await loop.run_in_executor(
            None, lambda: oauth_client.get_access_token(req)
        )
        self._access_token = resp.body.access_token or ""
        self._token_expires_at = time.monotonic() + (resp.body.expire_in or 7200)
        self.logger.debug("access token refreshed")
        return self._access_token


# ------------------------------------------------------------------
# Helpers
# ------------------------------------------------------------------


def _verify_sign(timestamp: str, secret: str, sign: str) -> tuple[bool, str]:
    """Verify DingTalk webhook HMAC-SHA256 signature."""
    if not timestamp:
        return False, "no timestamp found"
    if not sign:
        return False, "no sign found"
    try:
        string_to_sign = f"{timestamp}\n{secret}"
        expected = base64.b64encode(
            hmac.new(
                secret.encode("utf-8"),
                string_to_sign.encode("utf-8"),
                digestmod=hashlib.sha256,
            ).digest()
        ).decode("utf-8")
        return hmac.compare_digest(expected, sign), ""
    except Exception as e:
        return False, str(e)


register("dingtalk", DingTalkConfig, DingTalkDriver)
