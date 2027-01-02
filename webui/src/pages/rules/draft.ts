import type { DriverStatus, PlatformInfo, RuleMsgConfig, RuleObject } from "@/lib/types";

export type Catalog = { drivers: Record<string, DriverStatus>; platforms: PlatformInfo[] };
export type ChannelGroup = "channels" | "from" | "to";
export type ChannelField = { key: string; value: string };
export type ChannelRow = {
  uid: string;
  instanceId: string;
  fields: ChannelField[];
  msgOverride: RuleMsgConfig;
};

export type RuleDraft = Record<ChannelGroup, ChannelRow[]> & {
  original: RuleObject;
  id: string;
  type: "connect" | "forward";
  keywords: string;
  include: string;
  exclude: string;
  msg: RuleMsgConfig;
};

export type UpdateDraft = (patch: Partial<RuleDraft>) => void;

export function defaultFields(id: string, { drivers, platforms }: Catalog, fields: ChannelField[] = []) {
  const info = platforms.find((item) => item.platform === drivers[id]?.platform);
  const hints = info?.channel_fields ?? [];
  const choices = hints.filter((hint) => hint.choice);
  const selected =
    choices.find((hint) => fields.some((field) => field.key === hint.key && field.value.trim())) ??
    choices[0];
  const visible = hints.filter((hint) => !hint.choice || hint === selected);
  const defaults = visible.filter(
    (hint, index) => hint.required || hint.choice || hint.default || index === 0,
  );
  if (!fields.length) {
    return defaults.length
      ? defaults.map(({ key, default: value = "" }) => ({ key, value }))
      : [{ key: "chat_id", value: "" }];
  }
  if (!selected && !hints.some((hint) => hint.default)) return fields;
  return [
    ...defaults.map(({ key, default: fallback }) => ({
      key,
      value: fields.find((field) => field.key === key)?.value || fallback || "",
    })),
    ...fields.filter(({ key }) => {
      if (selected && key === "chat_type") return false;
      return !choices.some((hint) => hint.key === key) && !defaults.some((hint) => hint.key === key);
    }),
  ];
}

let sequence = 0;
export function makeRow(
  instanceId: string,
  catalog: Catalog,
  entry: Record<string, unknown> = {},
): ChannelRow {
  const { msg, ...address } = entry ?? {};
  const fields = Object.entries(address).map(([key, value]) => ({ key, value: String(value ?? "") }));
  return {
    uid: `channel-${++sequence}`,
    instanceId,
    fields: defaultFields(instanceId, catalog, fields),
    msgOverride: msg && typeof msg === "object" ? { ...msg } : {},
  };
}

export function toDraft(rule: RuleObject | null, catalog: Catalog): RuleDraft {
  const ids = Object.keys(catalog.drivers).slice(0, 2);
  function rows(group: ChannelGroup) {
    if (rule) return Object.entries(rule[group] ?? {}).map(([id, entry]) => makeRow(id, catalog, entry));
    if (!ids.length && group !== "to") return [makeRow("", catalog, { group_id: "" })];
    const selected = group === "channels" ? ids : group === "from" ? ids.slice(0, 1) : ids.slice(1);
    return selected.map((id) => makeRow(id, catalog));
  }
  return {
    original: rule ?? {},
    id: String(rule?.id ?? ""),
    type: !rule || rule.type === "connect" ? "connect" : "forward",
    channels: rows("channels"),
    from: rows("from"),
    to: rows("to"),
    keywords: joinValues(rule?.match?.keywords),
    include: joinValues(rule?.match?.users?.include),
    exclude: joinValues(rule?.match?.users?.exclude),
    msg: rule ? { ...rule.msg } : { msg_format: "{user} ({platform}): {msg}" },
  };
}

export function invalidChannel(draft: RuleDraft, { drivers, platforms }: Catalog) {
  const rows = draft.type === "connect" ? draft.channels : [...draft.from, ...draft.to];
  for (const { instanceId, fields } of rows) {
    const hints = platforms.find((item) => item.platform === drivers[instanceId]?.platform)?.channel_fields;
    if (!hints?.some((hint) => hint.choice || hint.enum)) continue;
    for (const hint of hints) {
      const field = fields.find(({ key }) => key === hint.key);
      if (!field && !hint.required) continue;
      if (!field?.value.trim() || (hint.enum && !hint.enum.includes(field.value))) {
        return `${instanceId}: ${hint.key}`;
      }
    }
  }
}

export function joinValues(values: string[] = []) {
  return values.map((value) => String(value).replace(/[\\,]/g, "\\$&")).join(", ");
}

export function splitValues(text: string, original?: string[]) {
  if (original && text === joinValues(original)) return original;
  return (text.match(/(?:\\[\\,]|[^,])+/g) ?? [])
    .map((value) => value.trim().replace(/\\([\\,])/g, "$1"))
    .filter(Boolean);
}

// Converting the form to a map must never silently overwrite a second instance or field.
export function duplicateKey(draft: RuleDraft) {
  const groups = draft.type === "connect" ? [draft.channels] : [draft.from, draft.to];
  for (const rows of groups) {
    const instances = new Set<string>();
    for (const row of rows) {
      const id = row.instanceId.trim();
      if (!id) continue;
      if (instances.has(id)) return id;
      instances.add(id);
      const fields = new Set<string>();
      for (const field of row.fields) {
        const key = field.key.trim();
        if (!key || !field.value.trim()) continue;
        if (fields.has(key)) return `${id}: ${key}`;
        fields.add(key);
      }
    }
  }
}

function cleanMessage(msg: RuleMsgConfig, override = false): RuleMsgConfig {
  return Object.fromEntries(
    Object.entries(msg)
      .filter(([, value]) => String(value ?? "").trim())
      .map(([key, value]) => {
        const trim = override || key === "webhook_title" || key === "webhook_avatar";
        return [key, trim && typeof value === "string" ? value.trim() : value];
      }),
  );
}

function channelMap(rows: ChannelRow[]) {
  return Object.fromEntries(
    rows
      .filter((row) => row.instanceId.trim())
      .map((row) => {
        const address: Record<string, unknown> = Object.fromEntries(
          row.fields
            .filter(({ key, value }) => key.trim() && value.trim())
            .map(({ key, value }) => [key.trim(), value.trim()]),
        );
        const msg = cleanMessage(row.msgOverride, true);
        if (Object.keys(msg).length) address.msg = msg;
        return [row.instanceId.trim(), address];
      }),
  );
}

export function fromDraft(draft: RuleDraft): RuleObject {
  // Retain extension fields from the source document when editing the supported fields.
  const out = { ...draft.original, type: draft.type };
  if (draft.id.trim()) out.id = draft.id.trim();
  else delete out.id;
  if (draft.type === "connect") {
    delete out.from;
    delete out.to;
    out.channels = channelMap(draft.channels);
  } else {
    delete out.channels;
    out.from = channelMap(draft.from);
    out.to = channelMap(draft.to);
  }
  const match = { ...draft.original.match };
  const keywords = splitValues(draft.keywords, match.keywords);
  const include = splitValues(draft.include, match.users?.include);
  const exclude = splitValues(draft.exclude, match.users?.exclude);
  if (keywords.length) match.keywords = keywords;
  else delete match.keywords;
  if (include.length || exclude.length) match.users = { ...match.users, include, exclude };
  else delete match.users;
  if (Object.keys(match).length) out.match = match;
  else delete out.match;
  const msg = cleanMessage(draft.msg);
  if (Object.keys(msg).length) out.msg = msg;
  else delete out.msg;
  return out;
}
