import type { DriverStatus, RuleObject } from "@/lib/types";
import { ruleChannels } from "./metrics";

export function layoutTopology(drivers: Record<string, DriverStatus>, rules: RuleObject[]) {
  // A route gets one junction, even if it has many channels. This keeps a
  // two-way rule linear in its channel count instead of drawing a clique.
  const left = new Set<string>();
  const right = new Set<string>();
  for (const rule of rules) {
    if (rule.type === "connect") continue;
    Object.keys(rule.from ?? {}).forEach((id) => left.add(id));
    Object.keys(rule.to ?? {}).forEach((id) => right.add(id));
  }
  function assign(id: string) {
    if (left.has(id) || right.has(id)) return;
    (left.size <= right.size ? left : right).add(id);
  }
  const routes = rules
    .map((rule, index) => {
      const connect = rule.type === "connect";
      const ids = ruleChannels(rule);
      if (connect) ids.forEach(assign);
      const sources = connect ? ids.filter((id) => left.has(id)) : Object.keys(rule.from ?? {});
      const targets = connect ? ids.filter((id) => !left.has(id)) : Object.keys(rule.to ?? {});
      return {
        id: rule.id,
        label: rule.id || `rule-${index + 1}`,
        connect,
        sources,
        targets,
        ids,
      };
    })
    .filter((route) => route.ids.length > 0);
  Object.keys(drivers).forEach(assign);

  const height = Math.max(248, 86 * Math.max(left.size, right.size, routes.length) + 16);
  const center = (index: number, count: number) => (height * (index + 0.5)) / count;
  function column(ids: Set<string>, side: "left" | "right") {
    return Array.from(ids, (id, i) => ({
      id,
      side,
      y: center(i, ids.size),
      driver: drivers[id],
    }));
  }
  const nodes = [...column(left, "left"), ...column(right, "right")];
  const positions = new Map(nodes.map((node) => [`${node.side}:${node.id}`, node.y]));
  const junctions = routes.map((route, index) => {
    const y = center(index, routes.length);
    // Use a normalized 1000-unit x axis; nodes use the same percentages.
    const edges = [
      ...route.sources.map((id) => ({ id, fromLeft: true })),
      ...route.targets.map((id) => ({ id, fromLeft: false })),
    ].map(({ id, fromLeft }) => {
      const key = `${fromLeft ? "left" : "right"}:${id}`;
      const nodeY = positions.get(key)!;
      const path = fromLeft
        ? `M290 ${nodeY} C345 ${nodeY} 345 ${y} 400 ${y}`
        : `M710 ${nodeY} C655 ${nodeY} 655 ${y} 600 ${y}`;
      return { key, id, path, fromLeft };
    });
    return { ...route, y, edges };
  });
  return { nodes, junctions, height };
}
