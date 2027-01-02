# WebUI 控制台

NextBridge 管理控制台基于 [shadcn-ui-template](https://github.com/LeiSureLyYrsc/shadcn-ui-template/tree/c21c647ff1fd69229f58703b5f18ca02fc7f2f80)（React 19、Tailwind CSS v4、shadcn/ui Radix Nova）。Docker 镜像已包含控制台。**从源码运行时，请先按下方步骤构建前端**；只使用管理 API 则无需构建。

## 开启方式

WebUI 复用管理 API 的开关与账密。在 `config.yaml` / `config.json` / `config.toml` 中开启即可：

```yaml
global:
  plugins:
    admin:
      enable: true
      user: admin
      password: change-me
      webui: true # 默认即为 true，设为 false 可仅保留纯 API
```

当 `global.plugins.admin.enable` 为 `true` 且 `global.http.enable` 保持 `unset` 时，NextBridge 会自动启动共享 HTTP 服务（即使当前没有配置任何 Webhook 驱动）。如果显式把 `global.http.enable` 设为 `false`，HTTP 服务和 WebUI 都不会启动。

启动后访问 `http://<你的地址>:<http.port>/_nextbridge/ui/`。如果根路径 `/` 没有被任何驱动占用，直接访问 `/` 会自动跳转到 `/_nextbridge/ui/`。

## 登录与安全

- WebUI 使用独立登录页面，登录成功后通过 `HttpOnly; SameSite=Strict` 签名 Cookie 保持会话（默认 12 小时），不会把密码保存在浏览器本地存储中。可用 `global.plugins.admin.session_ttl_seconds` 修改有效期。
- 登录接口内置按 IP 的失败限流（5 分钟内连续失败 8 次会暂时返回 `429`）。
- 原有 HTTP Basic Auth 仍然完全可用，不影响 `curl` 或 Prometheus 抓取。
- 所有写操作与登录失败都会写入 `logs/audit.log` 审计日志，实时日志流中的敏感 token 与密码会自动脱敏为 `***`。

::: tip 反向代理部署
前端使用相对路径加载静态资源，并自动识别 `global.http.root_path` 前缀。反代 SSE 流（`/_nextbridge/stream`）时请关闭响应缓冲（例如 Nginx 设置 `proxy_buffering off;`）。
:::

## 主要功能与体验

- **桌面与移动导航**：按 `Ctrl+B` / `⌘B` 折叠侧栏，按 `Ctrl+K` / `⌘K` 打开右侧命令面板，搜索页面、规则 ID 或驱动实例，或执行路由试跑和热重载。点击顶栏连接状态可查看服务概况。手机端可点击底栏或长按滑动切换，点「菜单」打开完整导航。
- **外观与登录壁纸**：默认使用 NextBridge 桥梁插画。管理员可在「系统设置 → 外观与偏好 → 登录壁纸」更换图片，调整模糊程度与轮换方式，点击「保存到服务器」后，在登录页或刷新后即可看到新壁纸效果。
- **可搜索的选择器**：规则、驱动、路由试跑与日志筛选均可在浮层内搜索，不会挤压抽屉布局。
- **内置双语配置说明与文档直达**：内置 17 个平台驱动的接入要点、频道键说明与字段讲解，以及规则模板变量与全局配置速查表，关键配置项旁提供 `?` 说明弹窗并直达 [NextBridge 官方文档](https://nextbridge.siiway.org/) 对应章节。

## 主要页面

在规则编辑器中，QQ 频道先选群聊或私聊，再填写对应的群号或 QQ 号。切换聊天类型会清空原 ID。云湖频道的聊天类型可选 `group`（默认）或 `user`。新建驱动的实例 ID 在所有平台间必须唯一。

- **总览**：统计卡展示消息吞吐量、投递可靠性、健康驱动和路由概况。交互拓扑与平台收发量图并排显示；点击节点筛选驱动，点击连线或规则名称编辑规则。下方标签可在驱动、规则、实时动态和系统详情间切换。
- **转发规则**：按同步方式、实例和关键词查找规则。点击规则 ID 查看详情，从行菜单进入编辑器，分区编辑频道、过滤条件和消息模板，也可切换到源码。路由试跑只展示匹配结果和投递预览，不会真实发送消息。
- **驱动与插件**：按平台、来源和状态筛选，查看详情或执行重启、重载、启停等操作。驱动抽屉根据所选平台生成配置项；密钥留空或保持 `***` 时保留原值。
- **实时动态**：查看、暂停或复制 SSE 日志，按事件和结果搜索操作审计，在详情中对比变更，按账号分组查询、新增或解除绑定。添加时选择两个不同实例并输入平台用户 ID，允许将新账号加入已有组；解绑只移除选中的账号。审计支持按 User-Agent 搜索。`global.log.memory_limit` 超过 300 时，点击「读取缓冲历史」可分页查看更早的内存日志。
- **系统设置**：除外观偏好外，可在「热更新设置」修改即时生效项，在「全局设置」通过表单修改其余需重启生效的全局项，并可编辑完整配置文件与完整规则文件。仅主动选择对应标签页时才请求含密钥的原文；编辑器可拖动调整高度，保存前会校验、检查版本、生成 `.bak` 备份并提示需要重启的配置段。切换页面或标签页时，未保存的更改会提示保存、放弃或取消。

## 壁纸存储与隐私

壁纸设置保存在 `NEXTBRIDGE_DATA_PATH` 下的 `webui/wallpapers.json`，上传图片保存在 `webui/wallpapers/`。默认数据目录是 `data/`，Docker Compose 已挂载该目录。保存后，其他设备下次打开或刷新登录页即可看到新壁纸；重启或重建前端不会丢失。恢复默认会立即清除本实例的自定义壁纸设置及不再使用的上传图片。

支持最多 20 张图片，单张不超过 2 MB、2400 万像素，格式为 JPEG、PNG、WebP、AVIF 或 GIF。反向代理需要允许上传请求（Base64 编码会额外增加约三分之一的大小）。首张自定义图片会替换默认插画。

**登录页公开可见。** 不要上传私人图片或使用带凭据的地址。HTTPS 外链和本站路径只保存地址，由访问者的浏览器直接加载，服务器不会代为下载。

## 开发与重新构建前端

Git 只跟踪 `webui/` 源码与依赖锁文件。Dockerfile 使用独立 Node.js 构建阶段安装锁定依赖、执行类型检查和构建，再将静态资源复制到 Python 镜像。运行时无需 Node.js，也不从 CDN 加载字体或脚本。

从源码部署或修改前端后，请使用 Node.js 24 和 pnpm 11.17.0 在仓库根目录运行：

```sh
pnpm --dir webui install --frozen-lockfile
pnpm --dir webui run typecheck
pnpm --dir webui run build
```

输出目录 `services/webui_assets/` 已被 Git 忽略。未构建时，已开启的 WebUI 会返回 HTTP 503 和构建提示，管理 API 仍可使用。构建后刷新页面即可。开发时可运行 `pnpm --dir webui run dev`，Vite 默认将 `/_nextbridge` 代理到 `http://127.0.0.1:9080`。
