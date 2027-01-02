import type { ConfigFormat } from "./config-format";

export type { ConfigFormat };

export type Lang = "zh" | "en";

export type RouteId = "overview" | "rules" | "runtime" | "activity" | "settings";

export type RuntimeTab = "drivers" | "plugins";

export type ActivityTab = "logs" | "audit" | "bindings";

export type NavTarget =
  | "overview"
  | "rules"
  | "runtime:drivers"
  | "runtime:plugins"
  | "activity:logs"
  | "activity:audit"
  | "activity:bindings"
  | "settings";

export type ThemeMode = "system" | "light" | "dark";

export interface SummaryData {
  version: string;
  commit_hash: string | null;
  is_dev: boolean;
  uptime_seconds: number;
  log_memory_limit: number;
  metrics: {
    totals: {
      recv: number;
      sent: number;
      failures: number;
      timeouts: number;
      reloads: number;
      restarts: number;
    };
    by_platform: Record<
      string,
      { recv: number; sent: number; failures: number; timeouts: number }
    >;
    by_instance: Record<
      string,
      { platform: string; recv: number; sent: number; restarts: number }
    >;
    by_rule: Record<string, number>;
  };
  db: {
    message_mappings: number;
    user_mappings: number;
    user_bindings: number;
    binding_codes: number;
  } | null;
  counts: {
    rules: number;
    drivers: number;
    drivers_healthy: number;
    plugins: number;
    plugins_enabled: number;
  };
  hot_reload_keys: string[];
  config_path: string | null;
}

export interface DriverStatus {
  platform: string;
  state: string;
  health: string;
  restart_count: number;
  error: string | null;
}

export interface PluginStatus {
  state: string;
  version: string;
  error: string | null;
  source: string;
}

export interface ChannelFieldHint {
  choice?: Record<Lang, string>;
  enum?: string[];
  default?: string;
  key: string;
  label: Record<Lang, string>;
  placeholder: string;
  required: boolean;
}

export interface PlatformInfo {
  platform: string;
  name: Record<Lang, string>;
  channel_fields: ChannelFieldHint[];
  loaded: boolean;
  capabilities: string[];
  config_schema: Record<string, unknown> | null;
}

export interface RuleMsgConfig {
  msg_format?: string;
  webhook_title?: string;
  webhook_avatar?: string;
  webhook_msg_format?: string;
  bot_msg_format?: string;
  [key: string]: unknown;
}

export interface RuleObject {
  id?: string;
  type?: "connect" | "forward";
  channels?: Record<string, Record<string, unknown>>;
  from?: Record<string, Record<string, unknown>>;
  to?: Record<string, Record<string, unknown>>;
  match?: {
    keywords?: string[];
    users?: {
      include?: string[];
      exclude?: string[];
    };
  };
  msg?: RuleMsgConfig;
  [key: string]: unknown;
}

export interface LogEntry {
  seq: number;
  ts: string;
  level: string;
  name: string;
  source: string;
  message: string;
}

export interface AuditEntry {
  ts: string;
  event: string;
  actor: string;
  source_ip: string;
  user_agent?: string;
  target: string;
  before: string | null;
  after: string | null;
  result: string;
  error: string;
}

export interface BindingGroup {
  global_user_id: string;
  members: Array<{
    instance_id: string;
    platform_user_id: string;
    display_name: string;
  }>;
}

export interface SimulationDelivery {
  target_instance: string;
  target_platform: string;
  target_channel: Record<string, unknown>;
  formatted_text: string;
  rich_header: { title?: string; content?: string; avatar?: string } | null;
  webhook_title: string | null;
  blocked_sensitive: boolean;
  skipped_echo: boolean;
}

export interface SimulationResult {
  input: {
    instance_id: string;
    platform: string;
    channel: Record<string, unknown>;
    user: string;
    user_id: string;
    text: string;
  };
  matched_rules: number;
  total_rules: number;
  results: Array<{
    rule_id: string;
    type: "connect" | "forward";
    matched: boolean;
    reason: string;
    deliveries: SimulationDelivery[];
  }>;
}

export interface AppDataSnapshot {
  summary: SummaryData | null;
  drivers: Record<string, DriverStatus>;
  plugins: Record<string, PluginStatus>;
  platforms: PlatformInfo[];
  rules: RuleObject[];
  rulesPath: string | null;
  rulesFormat: ConfigFormat;
  rulesSha: string | null;
  config: Record<string, unknown>;
  configPath: string | null;
  configFormat: ConfigFormat;
  configSha: string | null;
}

export interface LiveBridgeMessageEvent {
  event: "bridge.message";
  ts: number;
  instance_id: string;
  platform: string;
  channel: Record<string, unknown>;
  user: string;
  text: string;
}
