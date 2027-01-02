import type { PlatformInfo } from "@/lib/types";

export type DriverConfig = Record<string, unknown>;
export type Group = "connection" | "network" | "options";
export interface SchemaField {
  key: string;
  required: boolean;
  description: string;
  defaultValue?: unknown;
  kind: "boolean" | "number" | "json" | "text" | "secret" | "select";
  options?: unknown[];
  emptyJson?: unknown;
}

const connectionKeys = new Set([
  "protocol",
  "connection_mode",
  "ws_url",
  "reverse_ws_path",
  "send_method",
  "use_long_connection",
  "app_id",
  "app_key",
  "robot_code",
  "homeserver",
  "user_id",
  "api_url",
  "number",
  "server_url",
  "url",
  "method",
  "storage_dir",
  "service_account_file",
  "endpoint_url",
  "webhook_path",
  "listen_path",
]);
const networkKeys = new Set([
  "proxy",
  "media_proxy",
  "max_file_size",
  "connect_timeout",
  "ws_ssl_verify",
]);
const secretKey =
  /password|secret|token|webhook_url|api_key|apikey|access_key|private_key|credential|encrypt_key|service_account_json/i;

export function schemaFields(info?: PlatformInfo): SchemaField[] {
  const schema = info?.config_schema as {
    properties?: Record<string, DriverConfig>;
    required?: string[];
  } | null;
  if (!schema?.properties) return [];
  const required = new Set(schema.required);
  return Object.entries(schema.properties).map(([key, prop]) => {
    const variants: DriverConfig[] = Array.isArray(prop.anyOf) ? prop.anyOf : [prop];
    const types = new Set(variants.map((item) => item.type).filter((type) => type && type !== "null"));
    const choices = variants.find((item) => Array.isArray(item.enum))?.enum;
    const options = Array.isArray(choices)
      ? choices
      : info?.platform === "rocketchat" && key === "send_method"
        ? ["api", "webhook"]
        : undefined;
    let kind: SchemaField["kind"] = "text";
    if (options) kind = "select";
    else if (types.has("array") || types.has("object") || types.size > 1) kind = "json";
    else if (types.has("boolean")) kind = "boolean";
    else if (types.has("integer") || types.has("number")) kind = "number";
    else if (secretKey.test(key) || prop.writeOnly || prop.format === "password") kind = "secret";
    return {
      key,
      kind,
      options,
      required: required.has(key),
      description: String(prop.description ?? ""),
      defaultValue: prop.default,
      emptyJson: types.has("array") ? [] : {},
    };
  });
}

// A mode switch only changes placement. Inactive credentials remain editable in advanced options
// and are kept verbatim when toggling modes or serializing a draft.
export function groupFields(platform: string, fields: SchemaField[], values: DriverConfig) {
  const groups: Record<Group, SchemaField[]> = { connection: [], network: [], options: [] };
  const current = (key: string) => values[key] ?? fields.find((f) => f.key === key)?.defaultValue;
  const reverse = current("connection_mode") === "reverse";
  const webhook = current("send_method") === "webhook";
  const longConnection = current("use_long_connection") === true;
  function group(field: SchemaField): Group {
    const { key } = field;
    if (field.required) return "connection";
    if (platform === "qq" && (key === "ws_url" || key === "reverse_ws_path")) {
      return (key === "reverse_ws_path") === reverse ? "connection" : "options";
    }
    if (platform === "feishu" && longConnection && ["webhook_secret", "listen_path"].includes(key))
      return "options";
    if (platform === "slack" && key === "incoming_webhook_url" && !webhook) return "options";
    if (platform === "rocketchat") {
      if (webhook && ["auth_token", "server_url", "user_id"].includes(key)) return "options";
      if (!webhook && key === "webhook_url") return "options";
    }
    if (connectionKeys.has(key) || field.kind === "secret") return "connection";
    return networkKeys.has(key) ? "network" : "options";
  }
  for (const field of fields) groups[group(field)].push(field);
  if (!groups.connection.length) {
    groups.connection = groups.options.length ? groups.options.splice(0) : groups.network.splice(0);
  }
  return groups;
}
