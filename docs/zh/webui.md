# WebUI 控制台

NextBridge 内置一套基于 **React 19 + Tailwind CSS v4 + shadcn/ui（Base UI）** 的 WebUI 管理面板，采用标准 Neutral 中性灰浅色与暗色主题，所有前端资源与字体均随仓库离线打包，无需外网 CDN 或额外安装 Node.js。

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

- **shadcn/ui 原生侧边栏与用户菜单**：基于 shadcn/ui `Sidebar` 与 `Breadcrumb` 构建可折叠控制台布局，顶栏集成侧边栏切换、面包屑导航、路由试跑、`⌘K` 命令面板、实时状态弹窗与热重载按钮；左侧分组侧边栏直接联动「平台驱动 / 通用插件」与「实时日志 / 操作审计 / 账号绑定」子视图并显示实时计数徽章，支持 `⌘B` / `Ctrl+B` 一键收起为图标导航栏，左下角用户设置菜单（系统设置、主题、语言、官方文档与退出登录）在展开时向上弹出、收起时向右弹出。
- **平滑页面切换动效**：页面切换使用浏览器 View Transitions API 与 CSS 合成层淡入位移过渡（支持降级），固定侧边栏与顶栏并自动管理焦点路由，同时尊重系统「减少动态效果」偏好。
- **Portal 悬浮 Combobox 选择器**：基于 Base UI 的 `Combobox` 实现，在规则编辑器、驱动实例编辑器、路由试跑器与日志模块筛选中均以浮层展开菜单渲染，支持搜索过滤与自定义输入，避免抽屉或弹窗内的内容挤压。
- **内置双语配置说明与文档直达**：内置 17 个平台驱动的接入要点、频道键说明与字段讲解，以及规则模板变量与全局配置速查表，关键配置项旁提供 `?` 说明弹窗并直达 [NextBridge 官方文档](https://nextbridge.siiway.org/) 对应章节。

## 主要页面

- **总览**：展示版本/提交哈希、SSE 实时连接态与运行时长，提供 4 张带进度条与细分指标的核心 KPI 卡片（驱动与插件健康、消息吞吐总量与扇出比、投递可靠性与近期日志告警、路由与存储统计），内置可点击交互的跨平台连接拓扑图（有消息经过时连线上会滑过脉冲光点，可一键暂停动效）、含单实例收发量的驱动健康表格、各平台消息量与异常分布图表、系统与数据库映射/插件状态面板、按命中排序的活跃转发规则以及实时运行动态与最新日志摘要。
- **转发规则**：区分「双向互通（`connect`）」和「单向转发（`forward`）」，支持按类型与实例筛选，内置右侧抽屉式的可视化表单 / JSON 源码双模式编辑器、模板变量选择器、实时聊天气泡预览以及不真发消息的「路由试跑器」。
- **驱动与插件**：查看健康状态、重启或重载驱动、启停通用插件（遇到依赖冲突时会弹出二次确认），并可通过平台 Combobox 搜索并增删改 17+ 平台驱动实例配置（密钥字段留空或保持 `***` 会保留原值）。
- **实时动态**：通过 SSE 查看实时脱敏日志流（支持按级别与来源模块 Combobox 过滤）、在表格中浏览操作审计记录，以及查询或解绑 `/nb bind` 产生的跨平台账号绑定。
- **系统设置**：分为「外观与偏好」（跟随系统 / 浅色 / 暗色、动效开关、中英文界面）、「热更新设置」（6 项立即生效的全局项与原理解释）以及「完整配置文件」（校验、自动 `.bak` 备份、需重启配置段提示与可折叠配置段速查参考）。

## 开发与重新构建前端

日常运行 NextBridge 不需要安装 Node.js——编译好的静态资源已提交在 `services/webui_assets/` 中。如果修改了 `webui/` 下的前端源码，请执行：

```sh
pnpm --dir webui install
pnpm --dir webui run typecheck
pnpm --dir webui run build
```

构建产物会直接输出到 `services/webui_assets/`，刷新浏览器即可看到最新界面。
