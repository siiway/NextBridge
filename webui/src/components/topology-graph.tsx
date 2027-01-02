import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRightIcon,
  ArrowRightIcon,
  NetworkIcon,
  PauseIcon,
  PlayIcon,
  XIcon,
} from "lucide-react";
import { PlatformIcon } from "@/components/platform-icon";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useI18n } from "@/context/i18n-context";
import { useTheme } from "@/context/theme-context";
import type { DriverStatus, LiveBridgeMessageEvent, RuleObject } from "@/lib/types";
import { cn } from "@/lib/utils";
import { layoutTopology } from "@/pages/dashboard/topology-layout";

interface TopologyProps {
  drivers: Record<string, DriverStatus>;
  rules: RuleObject[];
  selectedNode: string | null;
  latestMessage: LiveBridgeMessageEvent | null;
  onSelectNode: (id: string | null) => void;
  onOpenRule: (id: string) => void;
}

const healthStyles: Record<string, [string, string]> = {
  healthy: ["stateHealthy", "bg-status-healthy"],
  unhealthy: ["stateUnhealthy", "bg-destructive"],
  error: ["stateError", "bg-destructive"],
  starting: ["stateStarting", "bg-status-warning"],
  degraded: ["stateDegraded", "bg-status-warning"],
  stopped: ["stateStopped", "bg-muted-foreground"],
  unknown: ["stateUnknown", "bg-muted-foreground"],
};

// Travel to the rule first, then fan out to its other endpoints. The path
// resets to invisible automatically when the animation ends or is cancelled.
function MessagePulse({
  path,
  message,
  incoming,
}: {
  path: string;
  message: LiveBridgeMessageEvent | null;
  incoming: boolean;
}) {
  const pulse = useRef<SVGPathElement>(null);
  useEffect(() => {
    if (!message || !pulse.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches)
      return;
    const animation = pulse.current.animate(
      [
        { strokeDashoffset: "16", opacity: 1 },
        { strokeDashoffset: "-100", opacity: 1 },
      ],
      {
        duration: 520,
        delay: incoming ? 0 : 440,
        direction: incoming ? "normal" : "reverse",
      },
    );
    return () => animation.cancel();
  }, [message, incoming]);
  return (
    <path
      ref={pulse}
      d={path}
      pathLength={100}
      opacity={0}
      stroke="var(--foreground)"
      strokeWidth={4}
      strokeLinecap="round"
      strokeDasharray="14 120"
      strokeDashoffset="16"
      vectorEffect="non-scaling-stroke"
      className="pointer-events-none"
    />
  );
}

export function TopologyGraph({
  drivers,
  rules,
  selectedNode,
  latestMessage,
  onSelectNode,
  onOpenRule,
}: TopologyProps) {
  const { t } = useI18n();
  const { motionEnabled, setMotionEnabled } = useTheme();
  const [hovered, setHovered] = useState<string | null>(null);
  const [activeRule, setActiveRule] = useState<number | null>(null);
  const seenMessage = useRef(latestMessage);
  const [pulse, setPulse] = useState<LiveBridgeMessageEvent | null>(null);
  useEffect(() => {
    const fresh = seenMessage.current !== latestMessage;
    seenMessage.current = latestMessage;
    setPulse(motionEnabled && fresh ? latestMessage : null);
    if (!fresh || !latestMessage || !motionEnabled) return;
    const timer = window.setTimeout(() => setPulse(null), 1000);
    return () => window.clearTimeout(timer);
  }, [latestMessage, motionEnabled]);
  const { nodes, junctions, height } = useMemo(() => layoutTopology(drivers, rules), [drivers, rules]);
  const activeNode = hovered ?? selectedNode;
  const related = junctions.filter((route, index) =>
    activeRule !== null ? activeRule === index : activeNode && route.ids.includes(activeNode),
  );
  const connected = new Set(related.flatMap((route) => route.ids));
  const highlighting = activeRule !== null || !!activeNode;
  const connects = rules.filter((rule) => rule.type === "connect").length;
  const motionLabel = t(motionEnabled ? "topologyPause" : "topologyResume");

  return (
    <Card className="min-w-0">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <div className="min-w-44 flex-1">
          <CardTitle>{t("topologyTitle")}</CardTitle>
          <CardDescription>{t("topologyDesc")}</CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {selectedNode && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onSelectNode(null)}
              aria-label={t("topologyClear")}
              title={t("topologyClear")}
            >
              <span className="max-w-28 truncate">{selectedNode}</span>
              <XIcon data-icon="inline-end" />
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={() => setMotionEnabled(!motionEnabled)}>
            {motionEnabled ? (
              <PauseIcon data-icon="inline-start" />
            ) : (
              <PlayIcon data-icon="inline-start" />
            )}
            {motionLabel}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="app-dot-backdrop flex min-h-60 flex-1 flex-col justify-center rounded-lg border bg-muted/20">
          {!nodes.length ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <NetworkIcon />
                </EmptyMedia>
                <EmptyTitle>{t("topologyEmpty")}</EmptyTitle>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="max-h-[min(24rem,62dvh)] overflow-y-auto">
              <div
                role="group"
                aria-label={t("topologyTitle")}
                className="@container/graph relative"
                style={{ height }}
              >
                <svg
                  aria-hidden="true"
                  className="absolute inset-0 size-full"
                  viewBox={`0 0 1000 ${height}`}
                  preserveAspectRatio="none"
                  fill="none"
                >
                  {junctions.map((route, index) => {
                    const bright = related.includes(route);
                    const source = pulse?.instance_id;
                    const sending =
                      source && (route.connect ? route.ids : route.sources).includes(source);
                    return (
                      <g
                        key={route.label}
                        onMouseEnter={() => setActiveRule(index)}
                        onMouseLeave={() => setActiveRule(null)}
                        onClick={() => route.id && onOpenRule(route.id)}
                        className={cn(
                          "transition-opacity",
                          route.id && "cursor-pointer",
                          highlighting && !bright && "opacity-20",
                        )}
                      >
                        <title>{route.label}</title>
                        {route.edges.map((edge) => {
                          const incoming = edge.id === source;
                          const pulsing = sending && (route.connect || edge.fromLeft === incoming);
                          return (
                            <g key={edge.key}>
                              <path
                                d={edge.path}
                                stroke="transparent"
                                strokeWidth={20}
                                vectorEffect="non-scaling-stroke"
                              />
                              <path
                                d={edge.path}
                                stroke={route.connect ? "var(--chart-2)" : "var(--chart-1)"}
                                strokeWidth={bright ? 3 : 2}
                                strokeDasharray={route.connect ? undefined : "5 4"}
                                vectorEffect="non-scaling-stroke"
                              />
                              {motionEnabled && pulsing && (
                                <MessagePulse path={edge.path} message={pulse} incoming={incoming} />
                              )}
                            </g>
                          );
                        })}
                      </g>
                    );
                  })}
                </svg>

                {nodes.map(({ id, driver, y, side }) => {
                  const selected = selectedNode === id;
                  const platform = driver?.platform || t("stateUnknown");
                  const [state, dot] = healthStyles[driver?.health] ?? healthStyles.unknown;
                  const label = `${id} (${platform}, ${t(state)})`;
                  return (
                    <Tooltip key={`${side}:${id}`}>
                      <TooltipTrigger asChild>
                        <Button
                          variant="outline"
                          aria-pressed={selected}
                          aria-label={label}
                          onMouseEnter={() => setHovered(id)}
                          onMouseLeave={() => setHovered(null)}
                          onFocus={() => setHovered(id)}
                          onBlur={() => setHovered(null)}
                          onClick={() => onSelectNode(selected ? null : id)}
                          style={{
                            top: y,
                            [side]: nodes.length === 1 && !junctions.length ? "36.5%" : "2%",
                          }}
                          className={cn(
                            "absolute h-16 w-[27%] -translate-y-1/2 flex-col gap-1 px-1 shadow-sm @md/graph:flex-row @md/graph:justify-start @md/graph:gap-2 @md/graph:px-3",
                            selected && "ring-2 ring-ring",
                            highlighting && id !== activeNode && !connected.has(id) && "opacity-45",
                          )}
                        >
                          <span className="relative shrink-0">
                            <PlatformIcon platform={platform} className="size-5 @md/graph:size-6" />
                            <span
                              className={cn(
                                "absolute -right-1 -bottom-1 size-2.5 rounded-full border-2 border-card",
                                dot,
                              )}
                            />
                          </span>
                          <span className="flex min-w-0 max-w-full flex-col text-left text-xs">
                            <span className="truncate">{id}</span>
                            <span className="hidden truncate font-normal text-muted-foreground @md/graph:block">
                              {platform}
                            </span>
                          </span>
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>{label}</TooltipContent>
                    </Tooltip>
                  );
                })}

                {junctions.map((route, index) => {
                  const label = `${t("edit")} ${route.label}: ${t(route.connect ? "typeConnect" : "typeForward")} (${route.connect ? route.ids.join(" ↔ ") : `${route.sources.join(", ")} → ${route.targets.join(", ")}`})`;
                  return (
                    <Tooltip key={route.label}>
                      <TooltipTrigger asChild>
                        <Button
                          variant={related.includes(route) ? "default" : "secondary"}
                          disabled={!route.id}
                          aria-label={label}
                          className={cn(
                            "absolute left-[40%] h-11 w-1/5 -translate-y-1/2 rounded-full px-2 shadow-sm",
                            highlighting && !related.includes(route) && "opacity-45",
                          )}
                          style={{ top: route.y }}
                          onMouseEnter={() => setActiveRule(index)}
                          onMouseLeave={() => setActiveRule(null)}
                          onFocus={() => setActiveRule(index)}
                          onBlur={() => setActiveRule(null)}
                          onClick={() => route.id && onOpenRule(route.id)}
                        >
                          {route.connect ? (
                            <ArrowLeftRightIcon data-icon="inline-start" />
                          ) : (
                            <ArrowRightIcon data-icon="inline-start" />
                          )}
                          <span className="hidden truncate text-xs @sm/graph:block">{route.label}</span>
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent className="max-w-72 break-all">{label}</TooltipContent>
                    </Tooltip>
                  );
                })}
              </div>
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground tabular-nums">
          <span className="flex items-center gap-2">
            <span className="h-0.5 w-6 bg-chart-2" />
            {t("typeConnect")} {connects}
          </span>
          <span className="flex items-center gap-2">
            <span className="w-6 border-t-2 border-dashed border-chart-1" />
            {t("typeForward")} {rules.length - connects}
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
