import type { Lang } from "./types";

export const DOCS_ORIGIN = "https://nextbridge.siiway.org";

export function docUrl(lang: Lang, slug: string): string {
  const clean = slug.replace(/^\/+/, "");
  return `${DOCS_ORIGIN}/${lang}/${clean}`;
}

export interface LocalizedText {
  zh: string;
  en: string;
}

export interface FieldDoc {
  label: LocalizedText;
  description: LocalizedText;
  detail?: LocalizedText;
  defaultValue?: string;
  example?: string;
  enumDescriptions?: Record<string, LocalizedText>;
}

export interface PlatformDocEntry {
  docSlug: string;
  short: string;
  transport: LocalizedText;
  needsHttpServer: boolean;
  summary: LocalizedText;
  setupTips: { zh: string[]; en: string[] };
  channelFieldDocs: Record<string, LocalizedText>;
  fields: Record<string, FieldDoc>;
}

export const SHARED_FIELD_DOCS: Record<string, FieldDoc> = {
  proxy: {
    label: { zh: "实例代理地址", en: "Instance Proxy" },
    description: {
      zh: "覆盖全局代理，仅用于此驱动实例的 API / Gateway 请求",
      en: "Overrides global.proxy for this driver's API / Gateway requests",
    },
    detail: {
      zh: "支持 http:// 或 socks5://。留空或 unset 会跟随 global.proxy 与环境变量；填 null 或 disabled 可显式禁用此实例的代理。",
      en: "Supports http:// or socks5://. Leave unset to inherit global.proxy and env vars; set to null or disabled to bypass proxy for this instance.",
    },
    example: "http://127.0.0.1:7890",
  },
  media_proxy: {
    label: { zh: "媒体下载代理", en: "Media Proxy" },
    description: {
      zh: "仅用于下载图片/视频/文件附件的代理，未设置时跟随 proxy",
      en: "Proxy used only when fetching attachments; defaults to proxy",
    },
    example: "http://127.0.0.1:7890",
  },
  max_file_size: {
    label: { zh: "单文件大小上限（字节）", en: "Max File Size (bytes)" },
    description: {
      zh: "转发附件时允许下载/上传的最大字节数，超限则回退为链接文字",
      en: "Maximum attachment size in bytes; larger files fall back to URL text",
    },
    defaultValue: "10485760 (10 MB)",
    example: "52428800",
  },
  listen_path: {
    label: { zh: "Webhook 挂载路径", en: "Webhook Path" },
    description: {
      zh: "挂载在 NextBridge 共享 HTTP 服务下的相对路径",
      en: "HTTP path mounted on NextBridge's shared FastAPI server",
    },
    detail: {
      zh: "请确保反向代理将该路径原样转发至 NextBridge 的 http.port（默认 9080）。",
      en: "Make sure your reverse proxy forwards this path to NextBridge's http.port (default 9080).",
    },
  },
  webhook_secret: {
    label: { zh: "Webhook 路径密钥", en: "Webhook Secret Segment" },
    description: {
      zh: "可选的安全验证密钥，避免未授权请求伪造回调事件",
      en: "Optional secret segment / token used to verify incoming webhook calls",
    },
  },
  enable_recall: {
    label: { zh: "同步消息撤回", en: "Sync Recalls" },
    description: {
      zh: "开启后会在该平台与其他平台之间同步撤回/删除操作",
      en: "Synchronize message deletions/recalls across bridged platforms",
    },
    defaultValue: "true",
  },
};

export const PLATFORM_DOCS: Record<string, PlatformDocEntry> = {
  qq: {
    docSlug: "drivers/qq",
    short: "QQ",
    transport: { zh: "OneBot 11 WS / 反向 WS", en: "OneBot 11 WS / Reverse WS" },
    needsHttpServer: false,
    summary: {
      zh: "通过 OneBot 11 WebSocket 协议接入 QQ，默认适配 NapCat，也支持 Lagrange.OneBot 与通用实现。",
      en: "Connects to QQ via OneBot 11 WebSocket. Supports NapCat (default), Lagrange.OneBot, and standard implementations.",
    },
    setupTips: {
      zh: [
        "正向模式（forward）：由 NextBridge 主动连接 NapCat 的 WS 服务端（如 ws://127.0.0.1:3001）。",
        "反向模式（reverse）：NextBridge 在共享 HTTP 服务暴露 /onebot/v11/<实例ID>，由 NapCat 作为 WS 客户端连入，此时需配置 Authorization: Bearer <ws_token>。",
        "QQ 没有原生编辑 API，其他平台编辑默认通过引用原消息并加 [编辑] 前缀模拟。",
      ],
      en: [
        "Forward mode: NextBridge connects to NapCat's WS server (e.g. ws://127.0.0.1:3001).",
        "Reverse mode: NextBridge exposes /onebot/v11/<instance_id> on the shared HTTP server for NapCat to connect with Authorization: Bearer <ws_token>.",
        "QQ lacks a native edit API; incoming edits are simulated as replies prefixed with edit_prefix ([编辑]).",
      ],
    },
    channelFieldDocs: {
      group_id: {
        zh: "QQ 群号（字符串或数字均可），默认桥接群消息。",
        en: "QQ group number (string or integer). Group messages are bridged by default.",
      },
      user_id: {
        zh: "私聊对象 QQ 号，仅在需要桥接私聊时填写（不要与 group_id 同时混用）。",
        en: "QQ user ID for direct messages (use instead of group_id).",
      },
    },
    fields: {
      protocol: {
        label: { zh: "OneBot 后端协议", en: "OneBot Backend Protocol" },
        description: {
          zh: "决定启用哪些扩展能力（如合并转发、流式上传）",
          en: "Determines which backend extensions are enabled (forward cards, stream upload)",
        },
        defaultValue: "napcat",
        enumDescriptions: {
          napcat: { zh: "推荐，支持流式上传与合并转发", en: "Recommended, full stream & forward support" },
          lagrange: { zh: "Lagrange.OneBot 兼容模式", en: "Lagrange.OneBot compatibility" },
          onebot_v11: { zh: "通用 OneBot v11 基础协议", en: "Generic OneBot v11 subset" },
        },
      },
      connection_mode: {
        label: { zh: "WebSocket 连接方向", en: "WebSocket Mode" },
        description: {
          zh: "正向由 NextBridge 发起连接；反向由 NapCat 主动连入共享 HTTP 服务",
          en: "forward connects out to NapCat; reverse accepts inbound WS from NapCat",
        },
        defaultValue: "forward",
        enumDescriptions: {
          forward: { zh: "正向 WS（连接 ws_url）", en: "Forward WS (connects to ws_url)" },
          reverse: { zh: "反向 WS（监听 reverse_ws_path）", en: "Reverse WS (listens on reverse_ws_path)" },
        },
      },
      ws_url: {
        label: { zh: "WebSocket 服务端地址", en: "WebSocket Server URL" },
        description: {
          zh: "正向模式下 OneBot 服务端的 WS/WSS 地址",
          en: "OneBot WS/WSS server URL when connection_mode is forward",
        },
        defaultValue: "ws://127.0.0.1:3001",
        example: "ws://127.0.0.1:3001",
      },
      ws_token: {
        label: { zh: "OneBot 访问令牌", en: "Access Token" },
        description: {
          zh: "正向作为 access_token 参数发送；反向校验 Authorization: Bearer 头",
          en: "Sent as access_token in forward mode; required as Bearer token in reverse mode",
        },
      },
      reverse_ws_path: {
        label: { zh: "反向 WS 路径", en: "Reverse WS Path" },
        description: {
          zh: "反向模式下挂载在共享 HTTP 服务的路径，留空默认 /onebot/v11/<实例ID>",
          en: "Mounted path on shared HTTP server; defaults to /onebot/v11/<instance_id>",
        },
        example: "/onebot/v11/qq_main",
      },
      ws_ssl_verify: {
        label: { zh: "校验 WSS TLS 证书", en: "Verify WSS TLS" },
        description: {
          zh: "使用自签名 wss:// 证书时可设为 false",
          en: "Set false only when connecting to a self-signed wss:// certificate",
        },
        defaultValue: "true",
      },
      file_send_mode: {
        label: { zh: "大文件上传方式", en: "File Upload Mode" },
        description: {
          zh: "stream 分块上传更适合大文件；不支持时改为 base64",
          en: "stream uses chunked upload_file_stream; base64 sends whole payload inline",
        },
        defaultValue: "stream",
      },
      cqface_mode: {
        label: { zh: "QQ 表情处理方式", en: "CQ Face Mode" },
        description: {
          zh: "gif 上传动态表情图；emoji 转为 :cqfaceNNN: 文本",
          en: "gif uploads animated GIFs; emoji emits :cqfaceNNN: inline tokens",
        },
        defaultValue: "gif",
        detail: {
          zh: "gif 模式优先查找本地 <data>/cqface-gif/，缺失时回退到 cqface_gif_host。",
          en: "gif checks <data>/cqface-gif/ first, then falls back to cqface_gif_host.",
        },
      },
      stream_threshold: {
        label: { zh: "自动切换流式阈值（字节）", en: "Stream Threshold (bytes)" },
        description: {
          zh: "大于 0 时，超过该体积的文件自动使用 stream 上传",
          en: "When > 0, files larger than this automatically switch to stream mode",
        },
        defaultValue: "0",
      },
      forward_render_enabled: {
        label: { zh: "启用合并转发 HTML 渲染", en: "Render Forward Cards" },
        description: {
          zh: "将 QQ 合并转发消息渲染为可浏览的网页链接",
          en: "Render QQ merged forward messages as standalone HTML pages",
        },
        defaultValue: "false",
      },
      forward_render_ttl_seconds: {
        label: { zh: "合并转发页面存活秒数", en: "Forward Page TTL (s)" },
        description: { zh: "过期后访问返回 404", en: "Pages expire to 404 after this duration" },
        defaultValue: "15552000",
      },
      forward_render_mount_path: {
        label: { zh: "合并转发挂载路径", en: "Forward Mount Path" },
        description: { zh: "HTML 渲染页挂载的 HTTP 路径", en: "HTTP mount path for rendered pages" },
        defaultValue: "/qq-forward",
      },
      forward_render_persist_enabled: {
        label: { zh: "持久化合并转发页面", en: "Persist Forward Pages" },
        description: { zh: "存入数据库，重启 NextBridge 后链接仍有效", en: "Store rendered pages in DB across restarts" },
        defaultValue: "false",
      },
      forward_render_image_method: {
        label: { zh: "合并转发图片模式", en: "Forward Image Method" },
        description: { zh: "url 经数据库提供；base64 直接内联 data URI", en: "url serves via HTTP; base64 inlines data URIs" },
        defaultValue: "url",
      },
      forward_render_asset_ttl_seconds: {
        label: { zh: "合并转发资源缓存秒数", en: "Forward Asset TTL (s)" },
        description: { zh: "缓存图片/资源的保留时长", en: "Retention for cached forward images/assets" },
        defaultValue: "1209600",
      },
      forward_render_base_url: {
        label: { zh: "合并转发公网前缀", en: "Forward Base URL" },
        description: {
          zh: "覆盖生成链接的前缀，格式为 {base_url}/{page_id}（不自动追加挂载路径）",
          en: "Custom link prefix formatted as {base_url}/{page_id} without auto-appending mount path",
        },
      },
      cqface_gif_host: {
        label: { zh: "表情 GIF 远程源", en: "CQ Face GIF Host" },
        description: {
          zh: "true 使用默认远程源，false 禁用远程回退，也可填写自定义 URL",
          en: "true uses default host, false disables remote fallback, or supply a custom base URL",
        },
        defaultValue: "true",
      },
      edit_via_reply: {
        label: { zh: "引用消息模拟编辑", en: "Simulate Edits via Reply" },
        description: {
          zh: "关闭后将忽略来自其他平台的编辑同步",
          en: "When false, incoming edits from other platforms are ignored",
        },
        defaultValue: "true",
      },
      edit_prefix: {
        label: { zh: "模拟编辑前缀", en: "Edit Prefix" },
        description: { zh: "附加在模拟编辑消息前的文本标记", en: "Prefix prepended to simulated edit replies" },
        defaultValue: "[编辑]",
      },
    },
  },
  discord: {
    docSlug: "drivers/discord",
    short: "DC",
    transport: { zh: "Gateway + Webhook / Bot", en: "Gateway + Webhook / Bot" },
    needsHttpServer: false,
    summary: {
      zh: "通过 Discord Gateway 接收消息，支持 Webhook（可自定义昵称头像）或 Bot 两种发送方式。",
      en: "Receives via Discord Gateway and sends via Webhook (custom name/avatar) or Bot account.",
    },
    setupTips: {
      zh: [
        "在 Discord 开发者门户的 Bot 设置中务必开启 Message Content Intent，否则收不到消息正文。",
        "使用 webhook 模式时，需要在每条规则的频道字典中填写该频道对应的 webhook_url。",
        "Webhook 不支持指定回复目标消息，开启 send_replies_as_bot 并填写 bot_token 可保留原生回复引用。",
      ],
      en: [
        "Enable Message Content Intent under the Bot tab in Discord Developer Portal.",
        "In webhook send_method, specify webhook_url inside each rule's channel entry.",
        "Webhooks cannot natively reply to a message; keep send_replies_as_bot enabled with bot_token to preserve reply threads.",
      ],
    },
    channelFieldDocs: {
      server_id: {
        zh: "Discord 服务器（Guild）ID，需在客户端开启「开发者模式」后右键复制。",
        en: "Discord Guild ID (enable Developer Mode to copy).",
      },
      channel_id: {
        zh: "Discord 频道 ID，右键频道名称即可复制。",
        en: "Discord channel ID (right-click channel to copy).",
      },
      webhook_url: {
        zh: "该频道的 Webhook URL（仅 send_method: webhook 时必填）。",
        en: "Channel Webhook URL (required when send_method is webhook).",
      },
    },
    fields: {
      send_method: {
        label: { zh: "发送方式", en: "Send Method" },
        description: { zh: "webhook 支持逐条伪装昵称头像；bot 使用机器人身份发送", en: "webhook supports per-message avatar/name; bot posts as the bot user" },
        defaultValue: "webhook",
      },
      bot_token: {
        label: { zh: "Bot Token", en: "Bot Token" },
        description: { zh: "接收消息、监听编辑/撤回及 bot 模式发送均需提供", en: "Required for receiving messages, edit/recall events, and bot sending" },
      },
      cqface_webhook_fallback: {
        label: { zh: "CQ 表情回退方式", en: "CQ Face Webhook Fallback" },
        description: { zh: "Webhook 含 :cqfaceNNN: 时改为 bot 发送或渲染 unicode", en: "How to handle :cqfaceNNN: tokens when sending via webhook" },
        defaultValue: "unicode",
      },
      send_replies_as_bot: {
        label: { zh: "回复优先用 Bot 发送", en: "Send Replies as Bot" },
        description: { zh: "保留 Discord 原生回复引用关系（需配置 bot_token）", en: "Preserve native Discord replies using bot_token even in webhook mode" },
        defaultValue: "true",
      },
      allow_mentions_everyone: {
        label: { zh: "允许 @everyone / @here", en: "Allow @everyone/@here" },
        description: { zh: "是否允许桥接消息触发全员提醒", en: "Allow bridged messages to ping @everyone/@here" },
        defaultValue: "false",
      },
      allow_mentions_users: {
        label: { zh: "允许 @用户 提醒", en: "Allow @user Mentions" },
        description: { zh: "是否允许触发 Discord 用户提及通知", en: "Allow bridged messages to ping users" },
        defaultValue: "true",
      },
      allow_mentions_roles: {
        label: { zh: "允许 @身份组 提醒", en: "Allow @role Mentions" },
        description: { zh: "是否允许触发身份组提及通知", en: "Allow bridged messages to ping roles" },
        defaultValue: "false",
      },
      sanitize_mass_mentions: {
        label: { zh: "净化全员提及", en: "Sanitize Mass Mentions" },
        description: { zh: "将传出文本中的 @everyone/@here 转为纯文本", en: "Neutralize @everyone/@here in outgoing text" },
        defaultValue: "true",
      },
      auto_link_image_hosts: {
        label: { zh: "自动转图片域名白名单", en: "Auto Link Image Hosts" },
        description: { zh: "单 URL 消息匹配这些域名时自动解析为图片附件", en: "Whitelist of hosts to resolve single-URL messages into images" },
        defaultValue: '["discordmedia.com", "tenor.com"]',
      },
      auto_link_image_show_original_url: {
        label: { zh: "保留解析前原链接", en: "Keep Original Image URL" },
        description: { zh: "自动解析图片成功时是否同时保留原始 URL 文本", en: "Keep the original link text alongside resolved image attachments" },
        defaultValue: "true",
      },
      enable_native_commands: {
        label: { zh: "启用原生斜杠指令", en: "Enable Native Slash Commands" },
        description: { zh: "注册 Discord 原生应用指令（如绑定/查询）", en: "Register Discord native slash commands" },
        defaultValue: "true",
      },
    },
  },
  telegram: {
    docSlug: "drivers/telegram",
    short: "TG",
    transport: { zh: "Bot API 长轮询", en: "Bot API Long Polling" },
    needsHttpServer: false,
    summary: {
      zh: "通过 @BotFather 创建的 Bot Token 以长轮询接收消息，无需公网地址。",
      en: "Uses Bot API long polling with a token from @BotFather; no public endpoint required.",
    },
    setupTips: {
      zh: [
        "确保 Bot 已加入目标群组；若要接收普通群聊消息，需在 BotFather 关闭 Privacy Mode 或将 Bot 设为管理员。",
        "群组 chat_id 通常为负数（如 -1001234567890）。",
        "Telegram Bot API 无法自动检测用户删消息，需回复该消息并发送 /recall 主动同步撤回。",
      ],
      en: [
        "Add the bot to target groups; disable Privacy Mode in @BotFather or grant admin so it receives all messages.",
        "Group chat_ids are negative numbers (e.g. -1001234567890).",
        "Telegram Bot API cannot detect user deletions; reply with /recall to propagate recalls.",
      ],
    },
    channelFieldDocs: {
      chat_id: {
        zh: "Telegram 会话 ID，超级群组以 -100 开头（可转发消息给 @userinfobot 查询）。",
        en: "Telegram chat ID; supergroups start with -100.",
      },
    },
    fields: {
      bot_token: {
        label: { zh: "Bot Token", en: "Bot Token" },
        description: { zh: "来自 @BotFather 的机器人令牌", en: "Bot token issued by @BotFather" },
      },
      rich_header_host: {
        label: { zh: "富头部预览服务 URL", en: "Rich Header Worker URL" },
        description: {
          zh: "搭配 <richheader/> 标签在消息上方渲染小型头像/标题预览卡片",
          en: "Renders compact OG link-preview cards above messages when using <richheader/>",
        },
        defaultValue: "https://richheader.siiway.top",
        detail: {
          zh: "默认使用官方公共 Cloudflare Worker，也可自部署仓库内的 cloudflare/richheader-worker.js。",
          en: "Uses the public Worker by default, or self-host cloudflare/richheader-worker.js.",
        },
      },
      avatar_proxy_host: {
        label: { zh: "头像代理 Worker URL", en: "Avatar Proxy Worker URL" },
        description: {
          zh: "用于安全代理 Telegram 用户头像，避免 URL 中暴露 bot_token",
          en: "Cloudflare Worker URL to proxy avatars without exposing bot_token",
        },
      },
      photo_padding_color: {
        label: { zh: "极端比例图片填充色", en: "Photo Padding Color" },
        description: { zh: "避免长图被 Telegram 拒绝发送，设为 null 可禁用", en: "Pad extreme aspect-ratio photos; set null to disable" },
        defaultValue: "#000000",
      },
      sanitize_accidental_mentions: {
        label: { zh: "防止误触发 @提及", en: "Sanitize Accidental @Mentions" },
        description: { zh: "在桥接文本的 @ 后插入零宽空格", en: "Insert zero-width space after @ to prevent unintended pings" },
        defaultValue: "true",
      },
    },
  },
  feishu: {
    docSlug: "drivers/feishu",
    short: "FS",
    transport: { zh: "长连接 WS / Webhook", en: "Long Connection WS / Webhook" },
    needsHttpServer: false,
    summary: {
      zh: "同时兼容飞书（中国大陆）与 Lark（国际版），推荐默认开启长连接模式免公网部署。",
      en: "Supports both Feishu (CN) and Lark (Global). Defaults to WebSocket long connection.",
    },
    setupTips: {
      zh: [
        "权限管理中需开通 im:message、im:message:receive_v1 与 im:resource；若需解析昵称头像再开通 contact:contact.base:readonly。",
        "推荐使用长连接模式（use_long_connection: true），无需配置公网请求 URL。",
        "若切换为 Webhook 模式，需把共享 HTTP 服务的 listen_path 暴露到公网。",
      ],
      en: [
        "Enable im:message, im:message:receive_v1, and im:resource permissions (plus contact:contact.base:readonly for names/avatars).",
        "Keep use_long_connection: true for local deployments with no public URL.",
        "If using HTTP webhook mode, expose listen_path from the shared HTTP server publicly.",
      ],
    },
    channelFieldDocs: {
      chat_id: {
        zh: "飞书开放群聊 ID（通常以 oc_ 开头），可在群设置或 API 调试台获取。",
        en: "Feishu open chat ID (starts with oc_).",
      },
    },
    fields: {
      app_id: { label: { zh: "App ID", en: "App ID" }, description: { zh: "飞书/Lark 自建应用的 App ID（cli_ 开头）", en: "Feishu/Lark App ID" } },
      app_secret: { label: { zh: "App Secret", en: "App Secret" }, description: { zh: "飞书/Lark 自建应用密钥", en: "Feishu/Lark App Secret" } },
      use_long_connection: {
        label: { zh: "使用长连接接收事件", en: "Use Long Connection" },
        description: { zh: "true 使用 WebSocket 免公网；false 使用 HTTP Webhook", en: "true uses outbound WebSocket; false uses HTTP Webhook" },
        defaultValue: "true",
      },
      verification_token: {
        label: { zh: "Verification Token", en: "Verification Token" },
        description: { zh: "仅 HTTP Webhook 模式用于校验事件来源", en: "Used only in HTTP Webhook mode" },
      },
      encrypt_key: {
        label: { zh: "Encrypt Key", en: "Encrypt Key" },
        description: { zh: "仅 HTTP Webhook 模式用于解密事件（不加密可留空）", en: "Used only for encrypted Webhook payloads" },
      },
    },
  },
  dingtalk: {
    docSlug: "drivers/dingtalk",
    short: "DT",
    transport: { zh: "HTTP Webhook", en: "HTTP Webhook" },
    needsHttpServer: true,
    summary: {
      zh: "通过钉钉企业内部机器人 HTTP 模式接收消息，并调用 v1.0 API 发送。",
      en: "Receives messages via DingTalk HTTP webhook and sends via robot v1.0 API.",
    },
    setupTips: {
      zh: [
        "依赖共享 HTTP 服务且需要公网可访问的接收地址，生产环境请务必配置 signing_secret。",
        "请在钉钉开放平台将机器人消息接收模式设为 HTTP 模式，路径对应 listen_path。",
      ],
      en: [
        "Requires the shared HTTP server and a publicly reachable endpoint. Configure signing_secret in production.",
        "Set the robot's receive mode to HTTP matching listen_path.",
      ],
    },
    channelFieldDocs: {
      open_conversation_id: {
        zh: "钉钉开放会话 ID（如 cidXXXXXXXX），可从群消息回调事件 openConversationId 字段获取。",
        en: "DingTalk open conversation ID (e.g. cidXXXXXXXX) from webhook payload.",
      },
    },
    fields: {
      app_key: { label: { zh: "App Key", en: "App Key" }, description: { zh: "钉钉企业内部应用 App Key", en: "DingTalk App Key" } },
      app_secret: { label: { zh: "App Secret", en: "App Secret" }, description: { zh: "钉钉应用 App Secret", en: "DingTalk App Secret" } },
      robot_code: { label: { zh: "Robot Code", en: "Robot Code" }, description: { zh: "发送群消息必填的机器人 Code", en: "Required robot code for sending messages" } },
      signing_secret: { label: { zh: "签名密钥", en: "Signing Secret" }, description: { zh: "校验钉钉 Webhook 请求签名，不填则跳过校验", en: "Verifies webhook signatures; skipped if empty" } },
    },
  },
  yunhu: {
    docSlug: "drivers/yunhu",
    short: "YH",
    transport: { zh: "HTTP Webhook", en: "HTTP Webhook" },
    needsHttpServer: true,
    summary: {
      zh: "通过云湖开放平台 Webhook 接收事件，默认内置 Cloudflare 媒体/头像代理兼容。",
      en: "Receives events via Yunhu HTTP webhook with optional media/avatar proxy worker.",
    },
    setupTips: {
      zh: [
        "依赖共享 HTTP 服务，需确保云湖服务端可从公网访问 webhook_path。",
        "如与 Discord 互通，建议保留默认 proxy_host 以便云湖服务器正常拉取头像与 CDN 附件。",
      ],
      en: [
        "Requires the shared HTTP server with webhook_path reachable by Yunhu.",
        "Keep proxy_host when bridging with Discord so Yunhu can fetch avatars and CDN attachments.",
      ],
    },
    channelFieldDocs: {
      chat_id: { zh: "云湖群聊 ID 或用户 ID，可从群设置或事件 payload message.chatId 获取。", en: "Yunhu group or user chat ID." },
      chat_type: { zh: "填写 group（默认）或 user。", en: "Either group (default) or user." },
    },
    fields: {
      token: { label: { zh: "机器人 Token", en: "Bot Token" }, description: { zh: "云湖开发者平台获取的 Bot Token", en: "Token from Yunhu developer console" } },
      webhook_path: { label: { zh: "Webhook 路径", en: "Webhook Path" }, description: { zh: "挂载在共享 HTTP 服务的回调路径", en: "HTTP path for incoming Yunhu callbacks" }, defaultValue: "/yunhu-webhook" },
      proxy_host: {
        label: { zh: "媒体/头像代理 Worker", en: "Media/Avatar Proxy Host" },
        description: { zh: "改写头像与 Discord CDN 链接便于云湖拉取", en: "Rewrites avatar and Discord CDN URLs for Yunhu access" },
        defaultValue: "https://yh-proxy.siiway.top",
      },
    },
  },
  kook: {
    docSlug: "drivers/kook",
    short: "KK",
    transport: { zh: "WebSocket (Bot)", en: "WebSocket (Bot)" },
    needsHttpServer: false,
    summary: {
      zh: "通过 khl.py WebSocket 接入 KOOK（原开黑啦）文字频道。",
      en: "Connects to KOOK text channels via khl.py WebSocket.",
    },
    setupTips: {
      zh: ["在 KOOK 开发者平台将连接方式设为 WebSocket，并提前将机器人邀请入目标服务器。"],
      en: ["Select WebSocket mode in KOOK Developer Center and invite the bot before starting."],
    },
    channelFieldDocs: {
      channel_id: { zh: "KOOK 文字频道 ID（右键频道 → 复制 ID）。", en: "KOOK text channel ID." },
    },
    fields: {
      token: { label: { zh: "机器人 Token", en: "Bot Token" }, description: { zh: "KOOK 开发者平台获取的 Bot Token", en: "Bot token from KOOK Developer Center" } },
    },
  },
  matrix: {
    docSlug: "drivers/matrix",
    short: "MX",
    transport: { zh: "Client-Server Sync", en: "Client-Server Sync" },
    needsHttpServer: false,
    summary: {
      zh: "通过 mautrix-python 长轮询接入 Matrix 房间，可选启用端到端加密（E2E）。",
      en: "Syncs with Matrix rooms via mautrix-python with optional E2E encryption.",
    },
    setupTips: {
      zh: [
        "password 与 access_token 至少填写一项；请提前将 Bot 账号邀请进目标房间。",
        "开启 enable_e2e 后需确保 store_path 可持久化写入（Docker 建议挂到 data/ 下）。",
      ],
      en: [
        "Provide either password or access_token, and invite the bot account to target rooms.",
        "When enable_e2e is true, store_path must be persistent (e.g. under data/).",
      ],
    },
    channelFieldDocs: {
      room_id: { zh: "Matrix 房间 ID，格式如 !abc123:matrix.org。", en: "Matrix room ID such as !abc123:matrix.org." },
    },
    fields: {
      homeserver: { label: { zh: "Homeserver URL", en: "Homeserver URL" }, description: { zh: "Matrix 服务器地址", en: "Matrix homeserver base URL" }, example: "https://matrix.org" },
      user_id: { label: { zh: "完整用户 ID", en: "User ID" }, description: { zh: "Bot 的完整 Matrix ID", en: "Full Matrix user ID" }, example: "@mybot:matrix.org" },
      password: { label: { zh: "登录密码", en: "Password" }, description: { zh: "与 access_token 二选一", en: "Alternative to access_token" } },
      access_token: { label: { zh: "访问令牌", en: "Access Token" }, description: { zh: "与 password 二选一，推荐用于长期部署", en: "Alternative to password" } },
      enable_e2e: { label: { zh: "启用端到端加密 (E2E)", en: "Enable E2E Encryption" }, description: { zh: "自动加解密加密房间的消息", en: "Encrypt/decrypt messages in encrypted rooms" }, defaultValue: "false" },
      store_path: { label: { zh: "E2E 密钥存储目录", en: "E2E Store Path" }, description: { zh: "开启 E2E 时用于保存密钥状态", en: "Directory storing E2E keys" }, defaultValue: "data/e2e" },
      connect_timeout: { label: { zh: "连接超时（秒）", en: "Connect Timeout (s)" }, description: { zh: "同步请求连接超时时间", en: "Timeout for homeserver connection requests" } },
    },
  },
  mattermost: {
    docSlug: "drivers/mattermost",
    short: "MM",
    transport: { zh: "WebSocket + REST", en: "WebSocket + REST" },
    needsHttpServer: false,
    summary: {
      zh: "通过 WebSocket 实时接收、REST API 发送，支持自托管与云端 Mattermost。",
      en: "Connects to self-hosted or cloud Mattermost using WebSocket + REST API.",
    },
    setupTips: {
      zh: ["推荐在系统控制台创建机器人账号并邀请进目标频道；未加入的频道不会推送事件。"],
      en: ["Create a Bot Account in System Console and invite it to every bridged channel."],
    },
    channelFieldDocs: {
      channel_id: { zh: "Mattermost 频道 ID（非频道 slug，可通过 REST API 查询）。", en: "Mattermost channel ID (obtainable via REST API)." },
    },
    fields: {
      server_url: { label: { zh: "服务器 URL", en: "Server URL" }, description: { zh: "Mattermost 服务器基础地址", en: "Base URL of your Mattermost server" }, example: "https://mattermost.example.com" },
      token: { label: { zh: "机器人 / 个人令牌", en: "Bot / Personal Token" }, description: { zh: "用于认证 WebSocket 与 REST 请求", en: "Bot token or personal access token" } },
    },
  },
  rocketchat: {
    docSlug: "drivers/rocketchat",
    short: "RC",
    transport: { zh: "Outgoing Webhook + API/WH", en: "Outgoing Webhook + API/WH" },
    needsHttpServer: true,
    summary: {
      zh: "通过 Outgoing Webhook 接收事件，支持 API 模式（上传附件）与 Webhook 模式发送。",
      en: "Receives via Outgoing Webhook and sends via REST API or Incoming Webhook.",
    },
    setupTips: {
      zh: [
        "API 模式需填写 server_url、auth_token 和 user_id，且机器人须加入目标房间。",
        "Webhook 模式只需填写 webhook_url，规则中无需 room_id，但不支持二进制文件上传。",
      ],
      en: [
        "API mode requires server_url, auth_token, and user_id; bot must join target rooms.",
        "Webhook mode only needs webhook_url and ignores room_id, without binary file uploads.",
      ],
    },
    channelFieldDocs: {
      room_id: { zh: "Rocket.Chat 房间 ID（仅 API 模式需要，例如 GENERAL）。", en: "Room ID (required only in API mode)." },
    },
    fields: {
      send_method: { label: { zh: "发送模式", en: "Send Method" }, description: { zh: "api 支持原生文件上传；webhook 推送到固定 URL", en: "api supports uploads; webhook posts to fixed URL" }, defaultValue: "api" },
      server_url: { label: { zh: "服务器 URL", en: "Server URL" }, description: { zh: "Rocket.Chat 服务器基础地址", en: "Rocket.Chat server base URL" } },
      auth_token: { label: { zh: "机器人访问令牌", en: "Auth Token" }, description: { zh: "API 模式必填", en: "Required in API mode" } },
      user_id: { label: { zh: "机器人 User ID", en: "Bot User ID" }, description: { zh: "API 模式必填", en: "Required in API mode" } },
      webhook_url: { label: { zh: "Incoming Webhook URL", en: "Incoming Webhook URL" }, description: { zh: "Webhook 发送模式必填", en: "Required in webhook send mode" } },
      webhook_token: { label: { zh: "Outgoing Webhook 令牌", en: "Outgoing Webhook Token" }, description: { zh: "校验 Rocket.Chat 回调请求中的 token 字段", en: "Verifies token on incoming outgoing webhooks" } },
    },
  },
  signal: {
    docSlug: "drivers/signal",
    short: "SG",
    transport: { zh: "signal-cli-rest-api", en: "signal-cli-rest-api" },
    needsHttpServer: false,
    summary: {
      zh: "连接运行中的 signal-cli-rest-api 服务收发 Signal 消息（WS 接收 + HTTP 发送）。",
      en: "Connects to a running signal-cli-rest-api instance (WS receive + HTTP send).",
    },
    setupTips: {
      zh: ["需提前部署并注册/关联 bbernhard/signal-cli-rest-api 容器。"],
      en: ["Deploy and link bbernhard/signal-cli-rest-api before connecting."],
    },
    channelFieldDocs: {
      recipient: { zh: "私聊填手机号（如 +12025551234），群聊填 group.<base64id>。", en: "Phone number for DM or group.<base64id> for groups." },
    },
    fields: {
      api_url: { label: { zh: "REST API 地址", en: "API URL" }, description: { zh: "signal-cli-rest-api 服务地址", en: "Base URL of signal-cli-rest-api" }, example: "http://localhost:8080" },
      number: { label: { zh: "已注册手机号", en: "Registered Number" }, description: { zh: "带国家区号的 Signal 号码", en: "Signal phone number in E.164 format" }, example: "+12025551234" },
    },
  },
  slack: {
    docSlug: "drivers/slack",
    short: "SL",
    transport: { zh: "Socket Mode / Events API", en: "Socket Mode / Events API" },
    needsHttpServer: false,
    summary: {
      zh: "接收支持 Socket Mode（免公网）与 Events API，发送支持 Bot 与 Incoming Webhook。",
      en: "Supports Socket Mode (no public URL) or Events API, with Bot or Webhook sending.",
    },
    setupTips: {
      zh: [
        "配置了 xapp- 开头的 app_token 会优先启用 Socket Mode，无需公网地址。",
        "如需逐条消息自定义发送者昵称头像，请在 Slack OAuth 中添加 chat:write.customize 权限。",
      ],
      en: [
        "Setting app_token (xapp-...) enables Socket Mode with no public endpoint required.",
        "Add chat:write.customize OAuth scope to customize sender name/avatar per message.",
      ],
    },
    channelFieldDocs: {
      channel_id: { zh: "Slack 频道 ID（如 C0123456789）；仅 webhook 无 bot_token 时被忽略。", en: "Slack channel ID (ignored in webhook-only mode)." },
    },
    fields: {
      bot_token: { label: { zh: "Bot Token (xoxb-)", en: "Bot Token (xoxb-)" }, description: { zh: "Bot 发送、文件下载与用户信息解析所需", en: "Required for bot send, file downloads, and user names" } },
      app_token: { label: { zh: "App Token (xapp-)", en: "App Token (xapp-)" }, description: { zh: "Socket Mode 接收消息所需（推荐）", en: "Required for Socket Mode receiving (recommended)" } },
      send_method: { label: { zh: "发送方式", en: "Send Method" }, description: { zh: "bot 支持文件与自定义身份；webhook 仅文本", en: "bot supports files/custom sender; webhook is text-only" }, defaultValue: "bot" },
      incoming_webhook_url: { label: { zh: "Incoming Webhook URL", en: "Incoming Webhook URL" }, description: { zh: "send_method 为 webhook 时必填", en: "Required when send_method is webhook" } },
      signing_secret: { label: { zh: "Signing Secret", en: "Signing Secret" }, description: { zh: "Events API 模式校验请求签名", en: "Verifies Events API webhook signatures" } },
    },
  },
  teams: {
    docSlug: "drivers/teams",
    short: "TM",
    transport: { zh: "Azure Bot Webhook", en: "Azure Bot Webhook" },
    needsHttpServer: true,
    summary: {
      zh: "通过 Azure Bot Framework 接入 Microsoft Teams，需 HTTPS 公网终结点。",
      en: "Bridges Microsoft Teams via Azure Bot Framework over a public HTTPS endpoint.",
    },
    setupTips: {
      zh: ["生产环境必须通过 HTTPS 暴露 listen_path（默认 /api/messages）。"],
      en: ["Teams requires HTTPS for the messaging endpoint in production."],
    },
    channelFieldDocs: {
      conversation_id: { zh: "Teams 会话 ID，可从传入 Activity 日志中获取。", en: "Teams conversation ID from incoming Activity." },
      service_url: { zh: "租户对应的 Bot Framework 服务 URL。", en: "Regional Bot Framework service URL." },
    },
    fields: {
      app_id: { label: { zh: "Azure App ID", en: "Azure App ID" }, description: { zh: "Azure Bot 应用程序（客户端）ID", en: "Azure Bot Application (client) ID" } },
      app_secret: { label: { zh: "客户端密钥", en: "Client Secret" }, description: { zh: "Azure Bot 客户端密钥", en: "Azure Bot client secret" } },
    },
  },
  googlechat: {
    docSlug: "drivers/googlechat",
    short: "GC",
    transport: { zh: "HTTP Endpoint + REST", en: "HTTP Endpoint + REST" },
    needsHttpServer: true,
    summary: {
      zh: "通过 Google Cloud 服务账号与 Chat API 接入 Google Workspace 空间。",
      en: "Bridges Google Chat spaces using a service account and Chat REST API.",
    },
    setupTips: {
      zh: [
        "仅支持 Google Workspace 账号；service_account_file 与 service_account_json 二选一。",
        "设置 endpoint_url 可启用 Google OIDC 签名校验。",
      ],
      en: [
        "Requires Google Workspace; provide either service_account_file or service_account_json.",
        "Set endpoint_url to enable Google OIDC token verification.",
      ],
    },
    channelFieldDocs: {
      space_name: { zh: "Google Chat 空间资源名，如 spaces/AAAAxxxx。", en: "Google Chat space resource name, e.g. spaces/AAAAxxxx." },
    },
    fields: {
      service_account_file: { label: { zh: "服务账号密钥文件路径", en: "Service Account File" }, description: { zh: "JSON 密钥文件路径（与内联 JSON 二选一）", en: "Path to service account JSON key file" } },
      service_account_json: { label: { zh: "内联服务账号 JSON", en: "Service Account JSON" }, description: { zh: "直接粘贴 JSON 字符串（适合密钥管理）", en: "Inline service account JSON string" } },
      endpoint_url: { label: { zh: "完整公网端点 URL", en: "Public Endpoint URL" }, description: { zh: "配置后将校验 Google OIDC Bearer 签名", en: "Enables Google OIDC signature verification when set" } },
    },
  },
  vocechat: {
    docSlug: "drivers/vocechat",
    short: "VC",
    transport: { zh: "HTTP Webhook + REST", en: "HTTP Webhook + REST" },
    needsHttpServer: true,
    summary: {
      zh: "接入自托管 VoceChat 服务器，无需额外 Python 依赖。",
      en: "Bridges self-hosted VoceChat servers with zero extra dependencies.",
    },
    setupTips: {
      zh: ["在 VoceChat 机器人设置中填写 Webhook URL，并在频道中手动添加该机器人。"],
      en: ["Configure the Webhook URL in VoceChat bot settings and add the bot to target channels."],
    },
    channelFieldDocs: {
      gid: { zh: "VoceChat 群组 ID（打开频道时 URL 中的整数）。", en: "VoceChat group/channel integer ID." },
      uid: { zh: "VoceChat 私聊用户 ID（整数）。", en: "VoceChat user integer ID for DMs." },
    },
    fields: {
      server_url: { label: { zh: "服务器 URL", en: "Server URL" }, description: { zh: "VoceChat 服务器基础地址", en: "Base URL of your VoceChat server" } },
      api_key: { label: { zh: "Bot API Key", en: "Bot API Key" }, description: { zh: "在 VoceChat 设置 → 机器人 获取的密钥", en: "Bot API Key from VoceChat settings" } },
    },
  },
  whatsapp: {
    docSlug: "drivers/whatsapp",
    short: "WA",
    transport: { zh: "WhatsApp Web (neonize)", en: "WhatsApp Web (neonize)" },
    needsHttpServer: false,
    summary: {
      zh: "基于 neonize 直连 WhatsApp Web 多设备协议，无需 Node.js（Linux 需安装 libmagic）。",
      en: "Connects via neonize (WhatsApp Web multi-device) with no Node.js required.",
    },
    setupTips: {
      zh: [
        "首次启动请在终端扫码关联个人 WhatsApp 账号；认证状态保存在 storage_dir。",
        "Linux 容器/主机需安装 libmagic 系统库。",
      ],
      en: [
        "Scan the QR code printed in terminal on first launch; session persists at storage_dir.",
        "Linux hosts require libmagic installed.",
      ],
    },
    channelFieldDocs: {
      chat_id: { zh: "WhatsApp JID：私聊 <号码>@s.whatsapp.net，群聊 <ID>@g.us。", en: "WhatsApp JID: <phone>@s.whatsapp.net or <id>@g.us." },
    },
    fields: {
      storage_dir: { label: { zh: "会话数据库路径", en: "Storage Path" }, description: { zh: "保存 WhatsApp 关联状态的 SQLite 文件", en: "SQLite path storing WhatsApp linked session" }, defaultValue: "~/.nextbridge/whatsapp/<id>.db" },
    },
  },
  webhook: {
    docSlug: "drivers/webhook",
    short: "WH",
    transport: { zh: "Outbound HTTP (仅发送)", en: "Outbound HTTP (send-only)" },
    needsHttpServer: false,
    summary: {
      zh: "仅发送的通用 Webhook 驱动，可将桥接消息以 JSON 推送到任意 HTTP 服务或工作流。",
      en: "Send-only driver that forwards JSON payloads to any HTTP endpoint or automation workflow.",
    },
    setupTips: {
      zh: ["该驱动无接收端，规则中频道字典可留空 {}，其键值会原样透传到请求体 channel 字段。"],
      en: ["Send-only driver; leave rule channel dict empty {} or pass custom metadata."],
    },
    channelFieldDocs: {
      target: { zh: "可选目标标识，仅用于透传至 JSON payload 的 channel 字段。", en: "Optional label passed through in payload.channel." },
    },
    fields: {
      url: { label: { zh: "目标 HTTP URL", en: "Target URL" }, description: { zh: "接收 JSON payload 的目标地址", en: "Destination HTTP endpoint" }, example: "https://example.com/bridge-events" },
      method: { label: { zh: "HTTP 方法", en: "HTTP Method" }, description: { zh: "POST / PUT / PATCH", en: "POST, PUT, or PATCH" }, defaultValue: "POST" },
      headers: { label: { zh: "自定义请求头 (JSON)", en: "Custom Headers (JSON)" }, description: { zh: "如 Authorization 鉴权头", en: "Extra headers such as Authorization" }, defaultValue: "{}" },
    },
  },
};

export interface TemplateVarDoc {
  token: string;
  label: string;
  desc: LocalizedText;
  isPreset?: boolean;
}

export const RULE_TEMPLATE_VARS: TemplateVarDoc[] = [
  { token: "{user}", label: "{user}", desc: { zh: "发送者显示名称", en: "Sender display name" } },
  { token: "{msg}", label: "{msg}", desc: { zh: "消息正文内容", en: "Message text body" } },
  { token: "{platform}", label: "{platform}", desc: { zh: "来源平台名（如 qq、discord）", en: "Source platform name (e.g. qq, discord)" } },
  { token: "{instance_id}", label: "{instance_id}", desc: { zh: "来源实例 ID（与配置文件键一致）", en: "Source instance ID from config" } },
  { token: "{from}", label: "{from}", desc: { zh: "{instance_id} 的简短别名", en: "Alias for {instance_id}" } },
  { token: "{user_id}", label: "{user_id}", desc: { zh: "平台原生用户 ID", en: "Platform native user ID" } },
  { token: "{username}", label: "{username}", desc: { zh: "有用户名时带 @ 前缀，否则回退为用户 ID", en: "@username when available, else raw user ID" } },
  { token: "{nickname}", label: "{nickname}", desc: { zh: "发送者显示名称（{user} 别名）", en: "Alias for {user}" } },
  { token: "{user_avatar}", label: "{user_avatar}", desc: { zh: "发送者头像 URL（可能为空）", en: "Sender avatar URL (may be empty)" } },
  { token: "{time}", label: "{time}", desc: { zh: "消息时间戳（ISO 格式）", en: "ISO message timestamp" } },
  { token: "{source_mentioned_self}", label: "{source_mentioned_self}", desc: { zh: "源消息是否 @ 了机器人自身", en: "Whether source message mentioned the bot" } },
  {
    token: '<richheader title="{user}" content="{user_id} ({platform})"/>\n{msg}',
    label: "<richheader />",
    desc: { zh: "富头部卡片（TG 显示小卡片，DC 转粗斜体，QQ/飞书/钉钉转方括号前缀）", en: "Rich header card (OG card on TG, bold/italic on DC, bracket prefix elsewhere)" },
    isPreset: true,
  },
];

export interface HotConfigDoc {
  key: string;
  label: LocalizedText;
  short: LocalizedText;
  detail: LocalizedText;
  defaultValue: string;
  type: "text" | "number" | "boolean";
}

export const HOT_CONFIG_DOCS: HotConfigDoc[] = [
  {
    key: "command_prefix",
    label: { zh: "聊天指令前缀", en: "Command prefix" },
    short: { zh: "内置桥接指令前缀（不含前导斜杠）", en: "Prefix for built-in commands (no leading slash)" },
    detail: {
      zh: "修改后聊天中的 /nb bind、/nb notify 等指令会立即切换为 /<新前缀> bind。",
      en: "Changes commands like /nb bind and /nb notify to /<prefix> bind immediately.",
    },
    defaultValue: "nb",
    type: "text",
  },
  {
    key: "send_timeout",
    label: { zh: "慢发送转后台阈值（秒）", en: "Slow-send timeout (s)" },
    short: { zh: "超时消息转入后台慢队列，不阻塞后续消息", en: "Offloads slow sends to background workers" },
    detail: {
      zh: "单条消息发送超过该时长后，交由后台 4 个并发 worker 继续发送，避免大文件拖慢整条通道。",
      en: "Messages exceeding this duration continue in 4 background workers so later messages stay responsive.",
    },
    defaultValue: "2.0",
    type: "number",
  },
  {
    key: "strict_echo_match",
    label: { zh: "防回声严格模式", en: "Strict echo check" },
    short: { zh: "开启后仅当实例 ID 与频道均相同时才跳过回传", en: "Skip echo only when both instance and channel match" },
    detail: {
      zh: "默认关闭（OR 判定）可最大程度防止回声循环；若同一平台多群互转且需要同实例转发，请按需开启。",
      en: "Disabled by default (OR check) for maximum echo safety. Enable only if routing between channels of the same instance.",
    },
    defaultValue: "false",
    type: "boolean",
  },
  {
    key: "fuzzy_mention_match",
    label: { zh: "@提及昵称模糊匹配", en: "Fuzzy @mention matching" },
    short: { zh: "未绑定账号时尝试按昵称匹配目标平台成员", en: "Fallback to display name matching when unbound" },
    detail: {
      zh: "关闭时仅精确的 /nb bind 全局账号绑定或原生 @ 生效；开启后可减少未绑定用户的手动操作。",
      en: "When disabled, only exact /nb bind mappings trigger cross-platform mentions.",
    },
    defaultValue: "false",
    type: "boolean",
  },
  {
    key: "mention_notify_control",
    label: { zh: "允许成员自选 @ 提醒", en: "Allow @notify preferences" },
    short: { zh: "允许用户通过 /nb notify 控制哪些平台提醒自己", en: "Let users configure per-platform @mention alerts" },
    detail: {
      zh: "开启时用户可选择 all / whitelist / blacklist 模式；关闭后所有已绑定平台均会触发提醒。",
      en: "Users can choose all, whitelist, or blacklist; when disabled, all bound platforms are notified.",
    },
    defaultValue: "true",
    type: "boolean",
  },
  {
    key: "sanitize_nickname",
    label: { zh: "清理昵称隐形字符", en: "Strip invisible characters" },
    short: { zh: "移除昵称中的零宽字符、控制符与双向覆写符", en: "Remove zero-width, control, and bidi chars from names" },
    detail: {
      zh: "可避免诸如 U+200B 或 RLO 字符导致转发文本错位、Markdown 损坏或昵称伪装。",
      en: "Prevents zero-width spaces and bidi overrides from breaking formatting or spoofing names.",
    },
    defaultValue: "true",
    type: "boolean",
  },
];

export interface RawConfigSectionDoc {
  key: string;
  title: LocalizedText;
  hotReload: boolean;
  anchor: { zh: string; en: string };
  summary: LocalizedText;
  tips: { zh: string[]; en: string[] };
}

export const RAW_CONFIG_SECTIONS: RawConfigSectionDoc[] = [
  {
    key: "global",
    title: { zh: "global — 全局设置与代理", en: "global — Core & Proxy" },
    hotReload: false,
    anchor: { zh: "configuration#全局配置", en: "configuration#global-configuration" },
    summary: {
      zh: "proxy、base_url 以及 6 项热重载开关。",
      en: "proxy, base_url, and the 6 hot-reloadable options.",
    },
    tips: {
      zh: [
        "未设置 proxy 时会自动读取系统环境变量 http_proxy / https_proxy / all_proxy；填 disabled 可阻止继承。",
        "base_url 用于生成 QQ 合并转发等外部可访问链接，不含末尾斜杠。",
      ],
      en: [
        "Reads http_proxy / https_proxy / all_proxy env vars when unset; use disabled to opt out.",
        "base_url is used to construct external links such as QQ forward render pages.",
      ],
    },
  },
  {
    key: "log",
    title: { zh: "global.log — 日志与轮换", en: "global.log — Logging & Rotation" },
    hotReload: false,
    anchor: { zh: "configuration#日志配置", en: "configuration#logging-configuration" },
    summary: { zh: "控制台/文件日志级别、目录、轮换大小、保留天数与压缩格式。", en: "Console/file log levels, directory, rotation, retention, and compression." },
    tips: {
      zh: ["dir 为 null 时禁用文件日志；show_source 可选 auto / always / never。", "memory_limit 控制脱敏日志缓冲条数，范围 1–10000，默认 300，重启后生效。"],
      en: ["Set dir to null to disable file logs; show_source accepts auto / always / never.", "memory_limit holds 1–10000 redacted log entries (default 300). Restart to apply."],
    },
  },
  {
    key: "database",
    title: { zh: "global.database — 数据库后端", en: "global.database — Database" },
    hotReload: false,
    anchor: { zh: "configuration#数据库配置", en: "configuration#database-configuration" },
    summary: { zh: "SQLAlchemy 连接串（SQLite / MySQL / PostgreSQL）及映射保留天数。", en: "SQLAlchemy URL (SQLite / MySQL / PostgreSQL) and retention settings." },
    tips: {
      zh: [
        "SQLite 相对路径按 data/ 解析；PostgreSQL 裸写 postgresql:// 会自动改写为 postgresql+psycopg2://。",
        "pool_size、max_overflow 等连接池项仅适用于非 SQLite 数据库。",
      ],
      en: [
        "Relative SQLite paths resolve under data/; bare postgresql:// is rewritten to postgresql+psycopg2://.",
        "pool_size and max_overflow only apply to non-SQLite databases.",
      ],
    },
  },
  {
    key: "http",
    title: { zh: "global.http — 共享 HTTP 服务", en: "global.http — Shared HTTP Server" },
    hotReload: false,
    anchor: { zh: "configuration#http-服务器配置", en: "configuration#http-server-configuration" },
    summary: { zh: "host、port、root_path 与 enable（unset / true / false）。", en: "host, port, root_path, and enable (unset / true / false)." },
    tips: {
      zh: ["enable 为 unset 时，只要有 Webhook 驱动或开启了 admin/WebUI 就会自动启动；反代子路径需设置 root_path。"],
      en: ["With enable: unset, the server auto-starts if any webhook driver or admin/WebUI is enabled."],
    },
  },
  {
    key: "plugins",
    title: { zh: "global.plugins — 驱动与插件生命周期", en: "global.plugins — Drivers & Plugins" },
    hotReload: false,
    anchor: { zh: "configuration#插件配置", en: "configuration#plugin-configuration" },
    summary: { zh: "外部驱动/插件模块、自动重启策略、健康检查及 Admin API/WebUI 凭据。", en: "External modules, auto-restart policy, health checks, and Admin API/WebUI credentials." },
    tips: {
      zh: ["切勿将 plugins.admin.enable 设 true 时清空 password，否则校验会失败并拒绝保存。", "admin.session_ttl_seconds 配置登录有效期（60–2592000 秒，默认 43200），重启后生效。"],
      en: ["Keep plugins.admin.password non-empty while plugins.admin.enable is true.", "admin.session_ttl_seconds sets the session lifetime (60–2592000 seconds, default 43200). Restart to apply."],
    },
  },
  {
    key: "metrics",
    title: { zh: "global.metrics — 指标快照", en: "global.metrics — Metrics" },
    hotReload: false,
    anchor: { zh: "configuration#指标配置", en: "configuration#metrics-configuration" },
    summary: { zh: "控制 /_nextbridge/metrics Prometheus 端点与数据库快照周期。", en: "Controls Prometheus /_nextbridge/metrics exposure and DB snapshots." },
    tips: { zh: ["snapshot_interval 设为 0 可禁用周期写入数据库，仅保留内存计数。"], en: ["Set snapshot_interval to 0 to keep counters in memory only."] },
  },
  {
    key: "middleware",
    title: { zh: "global.middleware — 消息中间件", en: "global.middleware — Middleware" },
    hotReload: false,
    anchor: { zh: "configuration#中间件配置", en: "configuration#middleware-configuration" },
    summary: { zh: "enabled 列表按顺序在消息发送前执行转换或过滤。", en: "enabled list runs transforms/filters in order before sending." },
    tips: { zh: ["修改此项后需重启 NextBridge 生效。"], en: ["Restart NextBridge after changing middleware settings."] },
  },
];

export function getPlatformDoc(platform: string): PlatformDocEntry | undefined {
  return PLATFORM_DOCS[platform];
}

export function getFieldDoc(platform: string, key: string): FieldDoc | undefined {
  return PLATFORM_DOCS[platform]?.fields[key] ?? SHARED_FIELD_DOCS[key];
}
