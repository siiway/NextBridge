import * as React from "react";
import { ArrowLeftRightIcon, PauseIcon, PlayIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useI18n } from "@/context/i18n-context";
import { useTheme } from "@/context/theme-context";
import { useIsMobile } from "@/hooks/use-mobile";
import { getPlatformDoc } from "@/lib/docs-catalog";
import type {
  DriverStatus,
  LiveBridgeMessageEvent,
  RuleObject,
} from "@/lib/types";
import { getPlatformIconSrc, isDarkInkPlatform } from "./platform-icon";

interface GraphNode {
  id: string;
  platform: string;
  short: string;
  health: string;
  x: number;
  y: number;
}

interface GraphEdge {
  key: string;
  ruleId: string;
  type: "connect" | "forward";
  from: string;
  to: string;
  d: string;
}

interface PulseItem {
  id: number;
  d: string;
  reverse: boolean;
}

function buildGraph(
  drivers: Record<string, DriverStatus>,
  rules: RuleObject[],
  compact: boolean,
): { nodes: GraphNode[]; edges: GraphEdge[]; width: number; height: number } {
  const idToPlatform = new Map<string, string>();
  for (const [id, st] of Object.entries(drivers)) {
    idToPlatform.set(id, st.platform || "unknown");
  }
  for (const rule of rules) {
    const bucket =
      rule.type === "connect"
        ? rule.channels
        : { ...(rule.from || {}), ...(rule.to || {}) };
    for (const id of Object.keys(bucket || {})) {
      if (!idToPlatform.has(id)) idToPlatform.set(id, "unknown");
    }
  }

  const ids = Array.from(idToPlatform.keys());
  const count = ids.length;
  const width = compact ? 360 : 820;
  const height = compact ? 108 * Math.ceil(count / 2) : 300;
  const cx = width / 2;
  const cy = height / 2;
  const rx = count <= 2 ? 200 : Math.min(300, 165 + count * 24);
  const ry = count <= 2 ? 0 : Math.min(102, 68 + count * 6);

  const nodeMap = new Map<string, GraphNode>();
  const nodes: GraphNode[] = ids.map((id, i) => {
    const angle =
      count === 1
        ? 0
        : count === 2
          ? i * Math.PI
          : -Math.PI / 2 + (2 * Math.PI * i) / count;
    // Narrow cards need readable labels and tappable nodes, not a scaled-down desktop SVG.
    const lastOdd = count % 2 === 1 && i === count - 1;
    const columnX = i % 2 === 0 ? 82 : width - 82;
    const x = compact
      ? (lastOdd ? cx : columnX)
      : (count === 1 ? cx : cx + Math.cos(angle) * rx);
    const y = compact ? 54 + 108 * Math.floor(i / 2) : cy + Math.sin(angle) * ry;
    const platform = idToPlatform.get(id) || "unknown";
    const meta = getPlatformDoc(platform);
    const node: GraphNode = {
      id,
      platform,
      short: meta?.short ?? platform.slice(0, 2).toUpperCase(),
      health: drivers[id]?.health || "unknown",
      x,
      y,
    };
    nodeMap.set(id, node);
    return node;
  });

  const edges: GraphEdge[] = [];
  const seenPairs = new Map<string, number>();

  const clipToRect = (
    rx0: number,
    ry0: number,
    px: number,
    py: number,
    hw = 74,
    hh = 28,
  ) => {
    const vx = px - rx0;
    const vy = py - ry0;
    const tx = vx !== 0 ? hw / Math.abs(vx) : Infinity;
    const ty = vy !== 0 ? hh / Math.abs(vy) : Infinity;
    const tVal = Math.min(tx, ty);
    if (!Number.isFinite(tVal)) return { x: rx0, y: ry0 };
    return { x: rx0 + vx * tVal, y: ry0 + vy * tVal };
  };

  const pushEdge = (
    ruleId: string,
    type: "connect" | "forward",
    from: string,
    to: string,
  ) => {
    const a = nodeMap.get(from);
    const b = nodeMap.get(to);
    if (!a || !b || from === to) return;
    const pairKey = [from, to].sort().join("::");
    const idx = seenPairs.get(pairKey) ?? 0;
    seenPairs.set(pairKey, idx + 1);

    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = Math.hypot(dx, dy) || 1;
    const nx = -dy / dist;
    const ny = dx / dist;
    const offset =
      (idx === 0 ? 1 : idx % 2 === 1 ? -1 : 1) * (16 + Math.floor(idx / 2) * 18);
    const mx = (a.x + b.x) / 2 + nx * offset;
    const my = (a.y + b.y) / 2 + ny * offset;

    const startPt =
      type === "forward" ? clipToRect(a.x, a.y, mx, my, 72, 26) : { x: a.x, y: a.y };
    const endPt =
      type === "forward" ? clipToRect(b.x, b.y, mx, my, 75, 29) : { x: b.x, y: b.y };

    edges.push({
      key: `${ruleId}:${from}:${to}:${idx}`,
      ruleId,
      type,
      from,
      to,
      d: `M ${startPt.x.toFixed(1)} ${startPt.y.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${endPt.x.toFixed(1)} ${endPt.y.toFixed(1)}`,
    });
  };

  for (const rule of rules) {
    const ruleId = String(rule.id || "");
    if (rule.type === "connect") {
      const chIds = Object.keys(rule.channels || {});
      for (let i = 0; i < chIds.length; i++) {
        for (let j = i + 1; j < chIds.length; j++) {
          pushEdge(ruleId, "connect", chIds[i], chIds[j]);
        }
      }
    } else {
      const fromIds = Object.keys(rule.from || {});
      const toIds = Object.keys(rule.to || {});
      for (const f of fromIds) {
        for (const dest of toIds) {
          pushEdge(ruleId, "forward", f, dest);
        }
      }
    }
  }

  return { nodes, edges, width, height };
}

function healthDotVar(health: string): string {
  if (health === "healthy") return "var(--status-healthy)";
  if (health === "unhealthy" || health === "error") return "var(--destructive)";
  if (health === "starting" || health === "degraded") return "var(--status-warning)";
  return "var(--muted-foreground)";
}

export function TopologyGraph({
  drivers,
  rules,
  selectedNode,
  latestMessage,
  onSelectNode,
  onOpenRule,
}: {
  drivers: Record<string, DriverStatus>;
  rules: RuleObject[];
  selectedNode: string | null;
  latestMessage: LiveBridgeMessageEvent | null;
  onSelectNode: (instanceId: string | null) => void;
  onOpenRule: (ruleId: string) => void;
}) {
  const { t } = useI18n();
  const { resolvedScheme, motionEnabled, setMotionEnabled } = useTheme();
  const [hoveredNode, setHoveredNode] = React.useState<string | null>(null);
  const [pulses, setPulses] = React.useState<PulseItem[]>([]);
  const pulseSeqRef = React.useRef(1);
  const lastMsgTsRef = React.useRef(0);

  const compact = useIsMobile();
  const graph = React.useMemo(
    () => buildGraph(drivers, rules, compact),
    [drivers, rules, compact],
  );

  React.useEffect(() => {
    if (!latestMessage || latestMessage.ts === lastMsgTsRef.current) return;
    lastMsgTsRef.current = latestMessage.ts;
    if (!motionEnabled) return;

    const matched = graph.edges.filter(
      (e) =>
        e.from === latestMessage.instance_id ||
        (e.type === "connect" && e.to === latestMessage.instance_id),
    );
    if (!matched.length) return;

    const added: PulseItem[] = matched.slice(0, 6).map((edge) => ({
      id: pulseSeqRef.current++,
      d: edge.d,
      reverse: edge.type === "connect" && edge.to === latestMessage.instance_id,
    }));
    setPulses((prev) => [...prev.slice(-10), ...added]);

    const timer = window.setTimeout(() => {
      const ids = new Set(added.map((p) => p.id));
      setPulses((prev) => prev.filter((p) => !ids.has(p.id)));
    }, 1150);
    return () => window.clearTimeout(timer);
  }, [latestMessage, motionEnabled, graph.edges]);

  const activeNode = hoveredNode ?? selectedNode;

  return (
    <Card>
      <CardHeader className="max-sm:flex max-sm:flex-col max-sm:gap-2">
        <CardTitle>{t("topologyTitle")}</CardTitle>
        <CardDescription>{t("topologyDesc")}</CardDescription>
        <CardAction className="flex flex-wrap items-center gap-2">
          {selectedNode && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onSelectNode(null)}
                  aria-label={t("topologyClear")}
                >
                  <span className="max-w-36 truncate font-mono">{selectedNode}</span>
                  <XIcon data-icon="inline-end" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("topologyClear")}</TooltipContent>
            </Tooltip>
          )}
          <Button
            variant="outline"
            aria-label={motionEnabled ? t("topologyPause") : t("topologyResume")}
            onClick={() => setMotionEnabled(!motionEnabled)}
          >
            {motionEnabled ? (
              <PauseIcon data-icon="inline-start" />
            ) : (
              <PlayIcon data-icon="inline-start" />
            )}
            <span>
              {motionEnabled ? t("topologyPause") : t("topologyResume")}
            </span>
          </Button>
        </CardAction>
      </CardHeader>

      <CardContent>
        {graph.nodes.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <ArrowLeftRightIcon />
              </EmptyMedia>
              <EmptyTitle>{t("topologyEmpty")}</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="max-md:max-h-[65dvh] max-md:overflow-y-auto rounded-lg border bg-muted/25">
              <svg
                viewBox={`0 0 ${graph.width} ${graph.height}`}
                role="group"
                aria-label={t("topologyTitle")}
                className="mx-auto h-auto w-full max-md:max-w-md"
              >
                <defs>
                  <marker
                    id="nb-topo-arrow"
                    viewBox="0 0 10 10"
                    refX="8.5"
                    refY="5"
                    markerWidth="6.5"
                    markerHeight="6.5"
                    orient="auto"
                  >
                    <path
                      d="M 0 1 L 10 5 L 0 9 z"
                      fill="var(--muted-foreground)"
                    />
                  </marker>
                </defs>

                {graph.edges.map((edge) => {
                  const isRelated =
                    !activeNode || edge.from === activeNode || edge.to === activeNode;
                  const stroke =
                    edge.type === "connect"
                      ? "var(--foreground)"
                      : "var(--muted-foreground)";
                  return (
                    <g
                      key={edge.key}
                      role="button"
                      aria-label={`${t("edit")} ${edge.ruleId}: ${edge.from} ${edge.type === "connect" ? "↔" : "→"} ${edge.to}`}
                      tabIndex={0}
                      className="cursor-pointer transition-opacity duration-150 focus-visible:outline-2 focus-visible:outline-ring"
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          onOpenRule(edge.ruleId);
                        }
                      }}
                      style={{ opacity: isRelated ? 0.85 : 0.16 }}
                      onClick={() => onOpenRule(edge.ruleId)}
                    >
                      <path
                        d={edge.d}
                        fill="none"
                        stroke="transparent"
                        strokeWidth="16"
                      />
                      <path
                        d={edge.d}
                        fill="none"
                        stroke={stroke}
                        strokeWidth={isRelated ? 1.8 : 1.2}
                        strokeDasharray={edge.type === "forward" ? "5 4" : undefined}
                        markerEnd={
                          edge.type === "forward" ? "url(#nb-topo-arrow)" : undefined
                        }
                      />
                      <title>{edge.ruleId}</title>
                    </g>
                  );
                })}

                {motionEnabled &&
                  pulses.map((p) => (
                    <circle
                      key={p.id}
                      r="4.5"
                      fill="var(--foreground)"
                      className="pointer-events-none"
                    >
                      <animateMotion
                        dur="1s"
                        repeatCount="1"
                        fill="freeze"
                        path={p.d}
                        keyPoints={p.reverse ? "1;0" : "0;1"}
                        keyTimes="0;1"
                        calcMode="spline"
                        keySplines="0.2 0 0 1"
                      />
                    </circle>
                  ))}

                {graph.nodes.map((node) => {
                  const isSelected = selectedNode === node.id;
                  const isDim =
                    Boolean(activeNode) &&
                    activeNode !== node.id &&
                    !graph.edges.some(
                      (e) =>
                        (e.from === activeNode && e.to === node.id) ||
                        (e.to === activeNode && e.from === node.id),
                    );
                  return (
                    <g
                      key={node.id}
                      transform={`translate(${node.x.toFixed(1)}, ${node.y.toFixed(1)})`}
                      className="cursor-pointer transition-opacity duration-150 focus-visible:outline-2 focus-visible:outline-ring"
                      style={{ opacity: isDim ? 0.3 : 1 }}
                      tabIndex={0}
                      role="button"
                      aria-pressed={isSelected}
                      aria-label={`${node.id} (${node.platform}, ${node.health})`}
                      onMouseEnter={() => setHoveredNode(node.id)}
                      onMouseLeave={() => setHoveredNode(null)}
                      onClick={() => onSelectNode(isSelected ? null : node.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onSelectNode(isSelected ? null : node.id);
                        }
                      }}
                    >
                      <rect
                        x="-70"
                        y="-25"
                        width="140"
                        height="50"
                        rx="10"
                        fill="var(--card)"
                        stroke={isSelected ? "var(--foreground)" : "var(--border)"}
                        strokeWidth={isSelected ? 2 : 1.2}
                      />
                      <rect
                        x="-58"
                        y="-14"
                        width="28"
                        height="28"
                        rx="7"
                        fill={
                          isDarkInkPlatform(node.platform) && resolvedScheme === "dark"
                            ? "var(--foreground)"
                            : "var(--muted)"
                        }
                      />
                      {(() => {
                        const iconSrc = getPlatformIconSrc(node.platform);
                        if (iconSrc) {
                          return (
                            <image
                              href={iconSrc}
                              x="-53"
                              y="-9"
                              width="18"
                              height="18"
                              preserveAspectRatio="xMidYMid meet"
                            />
                          );
                        }
                        return (
                          <text
                            x="-44"
                            y="4"
                            textAnchor="middle"
                            fontSize="10.5"
                            fontWeight="600"
                            fontFamily="var(--font-mono)"
                            fill="var(--foreground)"
                          >
                            {node.short}
                          </text>
                        );
                      })()}
                      <text
                        x="-22"
                        y="-2.5"
                        fontSize="12"
                        fontWeight="600"
                        fill="var(--card-foreground)"
                      >
                        {node.id.length > 10 ? `${node.id.slice(0, 9)}…` : node.id}
                      </text>
                      <circle
                        cx="-18"
                        cy="11.5"
                        r="3.2"
                        fill={healthDotVar(node.health)}
                      />
                      <text
                        x="-11"
                        y="14.5"
                        fontSize="10.5"
                        fontFamily="var(--font-mono)"
                        fill="var(--muted-foreground)"
                      >
                        {node.platform}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
              <div className="flex items-center gap-2">
                <span className="h-0.5 w-6 bg-foreground" />
                <span>{t("typeConnect")}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-6 border-t-2 border-dashed border-muted-foreground" />
                <span>{t("typeForward")}</span>
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
