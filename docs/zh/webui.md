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

- WebUI 使用独立登录页面，登录成功后通过 `HttpOnly; SameSite=Strict` 签名 Cookie 保持会话（默认 12 小时），不会把密码保存在浏览器本地存储中。
- 登录接口内置按 IP 的失败限流（5 分钟内连续失败 8 次会暂时返回 `429`）。
- 原有 HTTP Basic Auth 仍然完全可用，不影响 `curl` 或 Prometheus 抓取。
- 所有写操作与登录失败都会写入 `logs/audit.log` 审计日志，实时日志流中的敏感 token 与密码会自动脱敏为 `***`。

::: tip 反向代理部署
前端使用相对路径加载静态资源，并自动识别 `global.http.root_path` 前缀。反代 SSE 流（`/_nextbridge/stream`）时请关闭响应缓冲（例如 Nginx 设置 `proxy_buffering off;`）。
:::

## 主要功能与体验

- **桌面与移动导航**：桌面端用 `Ctrl+B` / `⌘B` 折叠侧栏，`Ctrl+K` / `⌘K` 打开命令面板。手机端可在悬浮底栏切换常用页面，点「菜单」打开完整导航和用户设置。
- **外观**：登录页与控制台共用浅色、暗色和跟随系统三种主题。页面在内容区内切换，主题切换支持圆形过渡，并尊重系统的「减少动态效果」偏好。
- **可搜索的选择器**：规则、驱动、路由试跑与日志筛选均可在浮层内搜索，不会挤压抽屉布局。
- **内置双语配置说明与文档直达**：内置 17 个平台驱动的接入要点、频道键说明与字段讲解，以及规则模板变量与全局配置速查表，关键配置项旁提供 `?` 说明弹窗并直达 [NextBridge 官方文档](https://nextbridge.siiway.org/) 对应章节。

## 主要页面

- **总览**：展示版本/提交哈希、SSE 实时连接态与运行时长，提供 4 张带进度条与细分指标的核心 KPI 卡片（驱动与插件健康、消息吞吐总量与扇出比、投递可靠性与近期日志告警、路由与存储统计），内置可点击交互的跨平台连接拓扑图（有消息经过时连线上会滑过脉冲光点，可一键暂停动效）、含单实例收发量的驱动健康表格、各平台消息量与异常分布图表、系统与数据库映射/插件状态面板、按命中排序的活跃转发规则以及实时运行动态与最新日志摘要。
- **转发规则**：区分「双向互通（`connect`）」和「单向转发（`forward`）」，支持按类型与实例筛选，内置右侧抽屉式的可视化表单 / JSON 源码双模式编辑器、模板变量选择器、实时聊天气泡预览以及不真发消息的「路由试跑器」。
- **驱动与插件**：查看健康状态、重启或重载驱动、启停通用插件（遇到依赖冲突时会弹出二次确认），并可通过平台 Combobox 搜索并增删改 17+ 平台驱动实例配置（密钥字段留空或保持 `***` 会保留原值）。
- **实时动态**：通过 SSE 查看实时脱敏日志流（支持按级别与来源模块 Combobox 过滤）、在表格中浏览操作审计记录，以及查询或解绑 `/nb bind` 产生的跨平台账号绑定。
- **系统设置**：分为「外观与偏好」（跟随系统 / 浅色 / 暗色、动效开关、中英文界面）、「热更新设置」（6 项立即生效的全局项与原理解释）以及「完整配置文件」（校验、自动 `.bak` 备份、需重启配置段提示与可折叠配置段速查参考）。

## 开发与重新构建前端

Git 只跟踪 `webui/` 源码与依赖锁文件。Dockerfile 使用独立 Node.js 构建阶段安装锁定依赖、执行类型检查和构建，再将静态资源复制到 Python 镜像。运行时无需 Node.js，也不从 CDN 加载字体或脚本。

从源码部署或修改前端后，请使用 Node.js 24 和 pnpm 11.17.0 在仓库根目录运行：

```sh
pnpm --dir webui install --frozen-lockfile
pnpm --dir webui run typecheck
pnpm --dir webui run build
```

输出目录 `services/webui_assets/` 已被 Git 忽略。未构建时，已开启的 WebUI 会返回 HTTP 503 和构建提示，管理 API 仍可使用。构建后刷新页面即可。开发时可运行 `pnpm --dir webui run dev`，Vite 默认将 `/_nextbridge` 代理到 `http://127.0.0.1:9080`。
