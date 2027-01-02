# 管理 API

NextBridge 提供一组用于运行时查看与管理的 HTTP API，由共享 HTTP 服务器在 `/_nextbridge` 前缀下提供。

::: warning 默认关闭
仅当 `global.plugins.admin.enable` 为 `true` 且设置了密码时，该 API 才可访问。否则除 `GET /_nextbridge/health` 外的所有路由都返回 `404`。
:::

## 鉴权

受保护的接口接受 HTTP Basic Auth 或由 `POST /_nextbridge/auth/login` 签发的 `HttpOnly; SameSite=Strict` 会话 Cookie（用于 [WebUI 控制台](./webui)），凭据来自：

```yaml
global:
  plugins:
    admin:
      enable: true
      user: admin
      password: change-me
      webui: true
```

鉴权为 fail-closed：管理 API 未启用时，受保护的路由（以及 `/_nextbridge/ui/`）根本不存在。鉴权失败会记入审计日志，且登录接口内置按 IP 的失败限流（5 分钟内失败 8 次返回 `429`）。

## 响应格式

除 `GET /_nextbridge/metrics` 外，所有响应都使用统一的信封结构；metrics 端点返回 Prometheus 文本格式。

成功：

```json
{ "ok": true, "data": { } }
```

错误：

```json
{
  "ok": false,
  "error": {
    "code": "invalid_rules",
    "message": "人类可读的信息",
    "details": null
  }
}
```

常见状态码：`400` 校验错误、`401` 鉴权失败、`403` 配置文件访问权限不足、`404` 目标不存在、`409` 乐观锁冲突、`503` 重载引擎不可用。

## 读端点

| 方法 | 路径 | 说明 |
|---|---|---|
| `GET` | `/_nextbridge/health` | 存活探针。公开，无需鉴权。 |
| `GET` | `/_nextbridge/drivers` | 驱动器实例状态 |
| `GET` | `/_nextbridge/plugins` | 插件状态 |
| `GET` | `/_nextbridge/metrics` | Prometheus 文本格式指标 |
| `GET` | `/_nextbridge/rules` | 当前规则及文件路径、格式（`json` / `yaml` / `toml`）、内容哈希 |
| `GET` | `/_nextbridge/config` | 当前配置及文件路径、格式（`json` / `yaml` / `toml`），敏感值已脱敏 |
| `GET` | `/_nextbridge/summary` | 运行版本、时长、结构化指标、数据库统计与热更新键列表 |
| `GET` | `/_nextbridge/platforms` | 已注册平台能力、频道字段提示与配置 JSON Schema |
| `GET` | `/_nextbridge/logs` | 最近已脱敏的内存日志记录（支持 `limit`、`level`、`source`） |
| `GET` | `/_nextbridge/audit` | 最近的操作审计日志记录（倒序） |
| `GET` | `/_nextbridge/bindings` | 查询 `/nb bind` 跨平台用户绑定分组（支持 `q` 搜索） |
| `GET` | `/_nextbridge/stream` | SSE 实时事件流（推送 `log`、`bridge.message`、`driver.*`、`plugin.*`） |
| `GET` | `/_nextbridge/ui/` | 内置 shadcn/ui WebUI 控制台（当 `plugins.admin.webui` 为 `true` 时挂载）；登录页无需认证，未构建时返回 `503` |
| `GET` | `/_nextbridge/wallpapers` | 公开登录壁纸清单，不包含管理员设置的图片名称。`config: null` 表示默认插画。 |
| `GET` | `/_nextbridge/wallpapers/{asset}` | 仅提供当前发布的上传图片，未发布的资源返回 `404`。 |
| `GET` / `PUT` / `DELETE` | `/_nextbridge/admin/wallpapers` | 管理员读取、保存或恢复默认。写入可通过 `If-Match` 提交读取到的 `revision`；版本冲突返回 `409`。 |

壁纸接口仅在管理 API 和 WebUI 均启用时注册。`PUT` 提交 JSON，包含 `items`、`rotationEnabled`、`intervalSeconds`（3–300）、`order`（`sequential` / `random`）和 `blurStrength`（0–48）。每项 `source` 为 `builtin`（`builtin: bridge` 或 `template`）、`url`（`url`）或 `upload`（新图片传 `data` 图片 Data URL，已发布图片复用 `asset`）。

`/platforms` 的 `name` 和 `channel_fields[].label` 按 `zh`、`en` 返回本地化文本，同时保留原来的扁平字段。驱动配置写入和删除均使用注册表检查平台：平台非法或未知返回 `400`，已知平台下的实例不存在返回 `404`。校验新声明但尚未加载的外部驱动时只检查配置结构，不执行草稿中的模块。

`/logs` 默认返回最近 200 条，最多为 `/summary` 的 `log_memory_limit` 条；`/stream` 使用 FastAPI 原生 SSE 推送并自动保活。`/admin/config/raw` 返回的哈希对应本次读取的原始字节；无文件、权限不足或非 UTF-8 编码时分别返回 `404`、`403`、`400`。标准后缀决定解析格式；自定义路径后缀未知时依次检测 JSON、TOML 和 YAML 对象。

## 规则

规则存储在规则文件（`rules.yaml` / `rules.json` / `rules.toml`）中，文件始终是真源。每次写入都会经过校验、备份（`.bak`）、原子写入，然后热重载。

| 方法 | 路径 | 说明 |
|---|---|---|
| `POST` | `/_nextbridge/admin/rules` | 追加单条规则（请求体为一个规则对象） |
| `PUT` | `/_nextbridge/admin/rules` | 替换整个规则列表（请求体 `{"rules": [...]}`） |
| `PUT` | `/_nextbridge/admin/rules/{id}` | 完整替换指定 id 的规则（移除未包含的旧可选字段，保留 YAML 规则注释） |
| `PATCH` | `/_nextbridge/admin/rules/{id}` | 将请求体合并进指定 id 的规则 |
| `DELETE` | `/_nextbridge/admin/rules/{id}` | 删除指定 id 的规则 |
| `POST` | `/_nextbridge/admin/rules/test` | 路由试跑器（Dry-Run）：不真发消息，返回命中规则与渲染预览。与真实转发共用匹配、目标选择、回声过滤和格式化逻辑，不执行命令、发送中间件或实际投递。 |
| `GET` | `/_nextbridge/admin/rules/raw` | 读取磁盘上的原始规则文件文本（YAML / JSON / TOML）与哈希；**包含完整规则内容**。 |
| `POST` | `/_nextbridge/admin/rules/validate` | 仅校验传入的 `{"content": "..."}` 原始规则文本，不写入磁盘 |
| `PUT` | `/_nextbridge/admin/rules/raw` | 校验、备份并原子写入完整原始规则，随后热重载；支持 `If-Match` / `expected_sha256` 乐观并发 |

### 乐观并发

为避免覆盖 API 之外做出的编辑，请将最近一次读取得到的 `sha256`（来自 `GET /_nextbridge/rules`）作为 `If-Match` 请求头或 `?expected_sha256=<sha>` 查询参数发送。若文件已变化，请求会以 `409 conflict` 失败。加 `?force=true` 可强制覆盖。

## 配置

| 方法 | 路径 | 说明 |
|---|---|---|
| `PATCH` | `/_nextbridge/admin/config` | 更新可热重载的全局键（请求体直接为键值对，如 `{"command_prefix": "nb"}`） |
| `GET` | `/_nextbridge/admin/config/raw` | 读取磁盘上的原始配置文件文本（YAML / JSON / TOML）与哈希；**包含未脱敏的密钥**。请使用 HTTPS，并仅授权可信管理员访问。 |
| `POST` | `/_nextbridge/admin/config/validate` | 仅校验传入的 `{"content": "..."}` 原始配置文本，不写入磁盘 |
| `PUT` | `/_nextbridge/admin/config/raw` | 校验、备份并原子写入完整原始配置（可配合 `apply_reload` 自动热重载，并返回需重启的键列表） |
| `PUT` | `/_nextbridge/admin/config/global` | 按表单结构合并 `global` 配置（请求体 `{"global": {...}}`），保留脱敏密钥，校验后写入并热重载可热更新项，返回需重启的键列表 |

`PATCH /_nextbridge/admin/config` 仅允许在运行时修改以下键；其它键返回 `400 not_hot_reloadable`，`details` 中给出允许的键集合：

`command_prefix`、`strict_echo_match`、`fuzzy_mention_match`、`mention_notify_control`、`send_timeout`、`sanitize_nickname`。

## 驱动器与账号绑定

| 方法 | 路径 | 说明 |
|---|---|---|
| `PUT` | `/_nextbridge/admin/drivers/{platform}/{instance_id}` | 新增或更新驱动实例配置（密钥字段传 `***` 时保留原值），保存后自动重载驱动 |
| `DELETE` | `/_nextbridge/admin/drivers/{platform}/{instance_id}` | 删除驱动实例配置并自动停止运行 |
| `POST` | `/_nextbridge/admin/bindings` | 请求体中的 `source` 和 `target` 各含字符串 `instance_id` 和 `platform_user_id`。选择不同实例的两个账号新建绑定，或将未绑定账号加入已有组。成功返回 `data.global_user_id`，绑定冲突返回 `409`。 |
| `DELETE` | `/_nextbridge/admin/bindings/{instance_id}/{platform_user_id}` | 仅解除指定账号的绑定，保留组内其他成员 |

## 插件

| 方法 | 路径 | 说明 |
|---|---|---|
| `POST` | `/_nextbridge/admin/plugins/{name}/enable` | 启用插件 |
| `POST` | `/_nextbridge/admin/plugins/{name}/disable` | 禁用插件 |
| `POST` | `/_nextbridge/admin/plugins/{name}/restart` | `disable → unload → load → enable` |

当仍有插件依赖目标插件时，禁用会以 `409` 失败。

## 驱动器

| 方法 | 路径 | 说明 |
|---|---|---|
| `POST` | `/_nextbridge/admin/drivers/{instance_id}/restart` | 以当前配置重启驱动器 |
| `POST` | `/_nextbridge/admin/drivers/{instance_id}/reload` | 重读配置并重建驱动器实例 |
| `POST` | `/_nextbridge/admin/reload/{instance_id}` | **已废弃**，`restart` 的别名 |

重载会依据磁盘上的配置重建实例。驱动器 webhook 的 HTTP 挂载路径无法在运行时更改。

## 全量重载

| 方法 | 路径 | 说明 |
|---|---|---|
| `POST` | `/_nextbridge/admin/reload` | 重载配置、规则以及所有有改动的驱动器 |

## SIGHUP

向进程发送 `SIGHUP` 会执行与 `POST /_nextbridge/admin/reload` 相同的全量重载。

## 审计日志

每次写操作与鉴权失败都会以每行一个 JSON 对象的形式追加到 `logs/audit.log`（按 `global.log.*` 的轮换设置轮换），并作为 `audit.<event>` 事件发布到事件总线。字段：

`ts`、`event`、`actor`、`source_ip`、`user_agent`、`target`、`before`、`after`、`result`、`error`。

`source_ip` 取自 ASGI 客户端地址。`user_agent` 清理控制字符后最多保留 256 个字符，不记录完整请求头。`config.raw_update` 与 `driver.config_update` 的 `before` / `after` 是包含 `changes` 与 `truncated` 的 JSON 字符串，每侧最多 500 字符。只展示变更字段，敏感值和第三方字段按需隐藏；`[missing]` 表示不存在，`[redacted]` 表示已脱敏。
