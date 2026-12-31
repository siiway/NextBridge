export type HotValues = Record<string, string | boolean>;

function configBool(value: unknown, fallback = false) {
  if (typeof value === "string") return ["true", "1", "yes"].includes(value.toLowerCase());
  return Boolean(value ?? fallback);
}

export function readHot(config: Record<string, unknown>): HotValues {
  const global = (config.global ?? {}) as Record<string, unknown>;
  return {
    command_prefix: String(global.command_prefix ?? "nb"),
    send_timeout: String(global.send_timeout ?? 2),
    strict_echo_match: configBool(global.strict_echo_match),
    fuzzy_mention_match: configBool(global.fuzzy_mention_match),
    mention_notify_control: configBool(global.mention_notify_control, true),
    sanitize_nickname: configBool(global.sanitize_nickname, true),
  };
}

export function hotPatch(original: HotValues, values: HotValues) {
  const patch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(values)) {
    if (value === original[key]) continue;
    if (key === "command_prefix") patch[key] = String(value).trim() || "nb";
    else if (key === "send_timeout") patch[key] = Number(value) || 2;
    else patch[key] = value;
  }
  return patch;
}
