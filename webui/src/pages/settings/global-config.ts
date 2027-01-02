import type { LocalizedText } from "@/lib/docs-catalog";

export type GlobalFieldKind =
  | "text"
  | "nullable-text"
  | "secret"
  | "number"
  | "nullable-number"
  | "boolean"
  | "select"
  | "nullable-select"
  | "list"
  | "json";

export interface GlobalFieldDoc {
  path: string;
  label: LocalizedText;
  description?: LocalizedText;
  kind: GlobalFieldKind;
  options?: string[];
  defaultValue?: unknown;
  placeholder?: string;
  min?: number;
  max?: number;
}

export interface GlobalSectionDoc {
  key: string;
  title: LocalizedText;
  fields: GlobalFieldDoc[];
}

export const GLOBAL_CONFIG_SECTIONS: GlobalSectionDoc[] = [
  {
    key: "general",
    title: { zh: "常规与代理", en: "General & proxy" },
    fields: [
      {
        path: "proxy",
        label: { zh: "全局代理", en: "Global proxy" },
        description: {
          zh: "覆盖所有支持代理的驱动；留空跟随环境变量，填 disabled 可显式禁用",
          en: "Overrides proxy for all drivers; leave empty to follow env vars, set disabled to opt out",
        },
        kind: "nullable-text",
        placeholder: "http://127.0.0.1:7890",
      },
      {
        path: "base_url",
        label: { zh: "公共基础 URL", en: "Public base URL" },
        description: {
          zh: "生成外部可访问链接（如 QQ 合并转发页面）时使用，不含末尾斜杠",
          en: "Used to generate externally reachable links such as QQ forward pages",
        },
        kind: "text",
        placeholder: "https://bridge.example.com",
      },
    ],
  },
  {
    key: "log",
    title: { zh: "日志", en: "Logging" },
    fields: [
      {
        path: "log.level",
        label: { zh: "控制台日志级别", en: "Console log level" },
        kind: "select",
        options: ["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"],
        defaultValue: "INFO",
      },
      {
        path: "log.file_level",
        label: { zh: "文件日志级别", en: "File log level" },
        kind: "select",
        options: ["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"],
        defaultValue: "DEBUG",
      },
      {
        path: "log.dir",
        label: { zh: "日志目录", en: "Log directory" },
        description: { zh: "留空禁用文件日志", en: "Leave empty to disable file logging" },
        kind: "nullable-text",
        defaultValue: "logs",
      },
      {
        path: "log.rotation_size",
        label: { zh: "日志轮换大小", en: "Rotation size" },
        kind: "text",
        defaultValue: "100 MB",
      },
      {
        path: "log.memory_limit",
        label: { zh: "内存日志条数", en: "Memory log limit" },
        kind: "number",
        defaultValue: 300,
        min: 1,
        max: 10000,
      },
      {
        path: "log.retention_days",
        label: { zh: "日志保留天数", en: "Retention days" },
        kind: "number",
        defaultValue: 7,
      },
      {
        path: "log.compression",
        label: { zh: "压缩格式", en: "Compression" },
        kind: "nullable-select",
        options: ["gz", "bz2", "xz", "lzma", "tar", "tar.gz", "tar.bz2", "tar.xz", "zip"],
        defaultValue: "zip",
      },
      {
        path: "log.show_source",
        label: { zh: "显示源码位置", en: "Show source" },
        kind: "select",
        options: ["auto", "always", "never"],
        defaultValue: "auto",
      },
    ],
  },
  {
    key: "database",
    title: { zh: "数据库", en: "Database" },
    fields: [
      {
        path: "database.url",
        label: { zh: "数据库 URL", en: "Database URL" },
        description: {
          zh: "SQLAlchemy 连接串，支持 SQLite / MySQL / PostgreSQL",
          en: "SQLAlchemy connection URL (SQLite / MySQL / PostgreSQL)",
        },
        kind: "text",
        defaultValue: "sqlite:///data.db",
      },
      {
        path: "database.echo",
        label: { zh: "输出 SQL 日志", en: "SQL echo" },
        kind: "boolean",
        defaultValue: false,
      },
      {
        path: "database.pool_size",
        label: { zh: "连接池大小", en: "Pool size" },
        kind: "nullable-number",
      },
      {
        path: "database.max_overflow",
        label: { zh: "连接池最大溢出", en: "Max overflow" },
        kind: "nullable-number",
      },
      {
        path: "database.pool_recycle",
        label: { zh: "连接回收时间（秒）", en: "Pool recycle (s)" },
        kind: "number",
        defaultValue: 3600,
      },
      {
        path: "database.sslmode",
        label: { zh: "PostgreSQL SSL 模式", en: "PostgreSQL SSL mode" },
        kind: "nullable-text",
        placeholder: "require",
      },
      {
        path: "database.connect_timeout",
        label: { zh: "PostgreSQL 连接超时（秒）", en: "PostgreSQL connect timeout (s)" },
        kind: "nullable-number",
      },
      {
        path: "database.application_name",
        label: { zh: "PostgreSQL 应用名", en: "PostgreSQL application name" },
        kind: "nullable-text",
      },
      {
        path: "database.message_mapping_retention_days",
        label: { zh: "消息映射保留天数", en: "Mapping retention days" },
        kind: "number",
        defaultValue: 30,
      },
    ],
  },
  {
    key: "http",
    title: { zh: "HTTP 服务", en: "HTTP server" },
    fields: [
      {
        path: "http.host",
        label: { zh: "监听地址", en: "Bind host" },
        kind: "text",
        defaultValue: "0.0.0.0",
      },
      {
        path: "http.port",
        label: { zh: "监听端口", en: "Bind port" },
        kind: "number",
        defaultValue: 9080,
      },
      {
        path: "http.root_path",
        label: { zh: "反向代理路径前缀", en: "Root path" },
        kind: "text",
        defaultValue: "",
      },
      {
        path: "http.client_ip_header",
        label: { zh: "客户端 IP 请求头", en: "Client IP header" },
        kind: "nullable-text",
        placeholder: "X-Forwarded-For",
      },
      {
        path: "http.log_level",
        label: { zh: "Uvicorn 日志级别", en: "Uvicorn log level" },
        kind: "select",
        options: ["critical", "error", "warning", "info", "debug"],
        defaultValue: "info",
      },
      {
        path: "http.enable",
        label: { zh: "启动模式", en: "Start mode" },
        kind: "select",
        options: ["unset", "true", "false"],
        defaultValue: "unset",
      },
    ],
  },
  {
    key: "plugins",
    title: { zh: "插件与管理 API", en: "Plugins & Admin API" },
    fields: [
      {
        path: "plugins.paths",
        label: { zh: "本地插件目录", en: "Local plugin paths" },
        kind: "list",
        defaultValue: [],
      },
      {
        path: "plugins.drivers.enabled",
        label: { zh: "启用的驱动", en: "Enabled drivers" },
        description: {
          zh: "留空表示按配置文件顶层键自动发现",
          en: "Empty auto-discovers drivers from top-level config keys",
        },
        kind: "list",
        defaultValue: [],
      },
      {
        path: "plugins.drivers.external",
        label: { zh: "外部驱动模块", en: "External drivers" },
        kind: "json",
        defaultValue: {},
      },
      {
        path: "plugins.general.enabled",
        label: { zh: "启用的通用插件", en: "Enabled plugins" },
        kind: "list",
        defaultValue: [],
      },
      {
        path: "plugins.general.external",
        label: { zh: "外部插件模块", en: "External plugins" },
        kind: "json",
        defaultValue: {},
      },
      {
        path: "plugins.config",
        label: { zh: "插件独立配置", en: "Plugin config" },
        kind: "json",
        defaultValue: {},
      },
      {
        path: "plugins.auto_restart",
        label: { zh: "崩溃自动重启", en: "Auto restart" },
        kind: "boolean",
        defaultValue: true,
      },
      {
        path: "plugins.max_restart_attempts",
        label: { zh: "最大重启次数", en: "Max restart attempts" },
        kind: "number",
        defaultValue: 5,
      },
      {
        path: "plugins.health_check_interval",
        label: { zh: "健康检查间隔（秒）", en: "Health check interval (s)" },
        kind: "number",
        defaultValue: 60,
      },
      {
        path: "plugins.admin.enable",
        label: { zh: "启用管理 API", en: "Enable Admin API" },
        kind: "boolean",
        defaultValue: false,
      },
      {
        path: "plugins.admin.user",
        label: { zh: "管理员用户名", en: "Admin username" },
        kind: "text",
        defaultValue: "admin",
      },
      {
        path: "plugins.admin.password",
        label: { zh: "管理员密码", en: "Admin password" },
        kind: "secret",
        defaultValue: "",
      },
      {
        path: "plugins.admin.webui",
        label: { zh: "启用 WebUI", en: "Enable WebUI" },
        kind: "boolean",
        defaultValue: true,
      },
      {
        path: "plugins.admin.session_ttl_seconds",
        label: { zh: "登录会话有效期（秒）", en: "Session TTL (s)" },
        kind: "number",
        defaultValue: 43200,
        min: 60,
        max: 2592000,
      },
    ],
  },
  {
    key: "metrics",
    title: { zh: "指标", en: "Metrics" },
    fields: [
      {
        path: "metrics.enabled",
        label: { zh: "启用指标收集", en: "Enable metrics" },
        kind: "boolean",
        defaultValue: true,
      },
      {
        path: "metrics.snapshot_interval",
        label: { zh: "快照间隔（秒）", en: "Snapshot interval (s)" },
        kind: "number",
        defaultValue: 60,
      },
    ],
  },
  {
    key: "middleware",
    title: { zh: "消息中间件", en: "Middleware" },
    fields: [
      {
        path: "middleware.enabled",
        label: { zh: "启用的中间件", en: "Enabled middleware" },
        kind: "list",
        defaultValue: [],
      },
    ],
  },
];

export function getNestedValue(source: Record<string, unknown>, path: string): unknown {
  let current: unknown = source;
  for (const segment of path.split(".")) {
    if (!current || typeof current !== "object" || Array.isArray(current)) return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

export function setNestedValue(target: Record<string, unknown>, path: string, value: unknown) {
  const segments = path.split(".");
  let current = target;
  for (let index = 0; index < segments.length - 1; index += 1) {
    const segment = segments[index];
    const next = current[segment];
    if (!next || typeof next !== "object" || Array.isArray(next)) {
      current[segment] = {};
    }
    current = current[segment] as Record<string, unknown>;
  }
  current[segments[segments.length - 1]] = value;
}
