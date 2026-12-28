import type { AppDataSnapshot, RuleObject } from "@/lib/types";

export function ruleChannels(rule: RuleObject) {
  if (rule.type === "connect") return Object.keys(rule.channels ?? {});
  return [...Object.keys(rule.from ?? {}), ...Object.keys(rule.to ?? {})];
}

export function dashboardMetrics({ summary, rules, drivers, plugins }: AppDataSnapshot) {
  const { metrics, counts } = summary ?? {};
  const totals = metrics?.totals;
  const recv = totals?.recv ?? 0;
  const sent = totals?.sent ?? 0;
  const failures = totals?.failures ?? 0;
  const timeouts = totals?.timeouts ?? 0;
  const attempts = sent + failures + timeouts;
  const platforms = Object.entries(metrics?.by_platform ?? {}).map(([platform, row]) => ({
    platform,
    ...row,
    total: row.recv + row.sent,
    issues: row.failures + row.timeouts,
  }));
  const traffic = platforms.sort((a, b) => b.total - a.total).slice(0, 8);
  const issues = platforms.filter((row) => row.issues > 0).sort((a, b) => b.issues - a.issues);

  const ranked = rules
    .map((rule, index) => {
      const id = String(rule.id || `rule-${index + 1}`);
      return {
        id,
        rawId: rule.id,
        connect: rule.type === "connect",
        channels: ruleChannels(rule).length,
        hits: metrics?.by_rule[id] ?? 0,
      };
    })
    .sort((a, b) => b.hits - a.hits);
  const instances = Object.values(drivers);
  const healthy =
    counts?.drivers_healthy ?? instances.filter((driver) => driver.health === "healthy").length;
  const totalDrivers = counts?.drivers ?? instances.length;
  return {
    recv,
    sent,
    failures,
    timeouts,
    traffic,
    issues,
    fanout: recv ? `1:${(sent / recv).toFixed(1)}` : "—",
    delivery: attempts ? (sent / attempts) * 100 : 100,
    topRules: ranked.slice(0, 6),
    totalRules: counts?.rules ?? rules.length,
    channels: ranked.reduce((n, rule) => n + rule.channels, 0),
    hits: ranked.reduce((n, rule) => n + rule.hits, 0),
    healthy,
    totalDrivers,
    platformCount: new Set(instances.map((driver) => driver.platform)).size,
    unhealthy: instances.filter((driver) => driver.health === "unhealthy" || driver.health === "error")
      .length,
    pluginError: Object.values(plugins).some((plugin) => plugin.state === "ERROR"),
    pluginCount: `${counts?.plugins_enabled ?? 0}/${counts?.plugins ?? Object.keys(plugins).length}`,
  };
}

export type DashboardMetrics = ReturnType<typeof dashboardMetrics>;
