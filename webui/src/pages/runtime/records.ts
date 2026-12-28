import type { TranslateFn } from "@/context/i18n-context";
import type { AppDataSnapshot, DriverStatus, PlatformInfo, PluginStatus, RuntimeTab } from "@/lib/types";

export type RuntimeRecord = { id: string } & (
  | { kind: "drivers"; status: DriverStatus; platform?: PlatformInfo }
  | { kind: "plugins"; status: PluginStatus }
);

export function recordsFor(data: AppDataSnapshot, tab: RuntimeTab): RuntimeRecord[] {
  if (tab === "plugins") {
    return Object.entries(data.plugins).map(([id, status]) => ({ kind: tab, id, status }));
  }
  const platforms = new Map(data.platforms.map((info) => [info.platform, info]));
  return Object.entries(data.drivers).map(([id, status]) => ({
    kind: tab,
    id,
    status,
    platform: platforms.get(status.platform),
  }));
}

export function originOf(row: RuntimeRecord) {
  return row.kind === "drivers" ? row.status.platform : row.status.source;
}

export function statusOf(row: RuntimeRecord) {
  return row.kind === "drivers" ? row.status.health : row.status.state;
}

const statusKeys = new Map([
  ["healthy", "stateHealthy"],
  ["starting", "stateStarting"],
  ["degraded", "stateDegraded"],
  ["unhealthy", "stateUnhealthy"],
  ["error", "stateUnhealthy"],
  ["stopped", "stateStopped"],
  ["unknown", "stateUnknown"],
  ["ENABLED", "stateEnabled"],
  ["DISABLED", "stateDisabled"],
  ["LOADED", "stateLoaded"],
  ["UNLOADED", "stateUnloaded"],
  ["ERROR", "stateError"],
]);

export function statusLabel(value: string, t: TranslateFn) {
  const key = statusKeys.get(value);
  return key ? t(key) : value;
}

export function matches(row: RuntimeRecord, query: string, t: TranslateFn) {
  if (!query.trim()) return true;
  const text = [
    row.id,
    originOf(row),
    row.status.state,
    statusOf(row),
    statusLabel(statusOf(row), t),
    ...(row.kind === "plugins"
      ? [`v${row.status.version}`]
      : [row.platform?.name_en, row.platform?.name_zh, ...(row.platform?.capabilities ?? [])]),
  ]
    .join(" ")
    .toLowerCase();
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}
