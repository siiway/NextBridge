import * as React from "react";
import {
  AlertTriangleIcon,
  ArrowDownLeftIcon,
  ArrowLeftRightIcon,
  ArrowRightIcon,
  ArrowUpRightIcon,
  BarChart3Icon,
  ClockIcon,
  CpuIcon,
  DatabaseIcon,
  FileCode2Icon,
  PencilIcon,
  PuzzleIcon,
  RefreshCwIcon,
  RotateCwIcon,
  SettingsIcon,
  TerminalIcon,
  XIcon,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { HealthBadge, PluginStateBadge } from "@/components/config-help";
import { PlatformIcon } from "@/components/platform-icon";
import { TopologyGraph } from "@/components/topology-graph";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useAppData } from "@/context/app-data-context";
import { useI18n } from "@/context/i18n-context";
import { api } from "@/lib/api";
import { formatUptime } from "@/lib/i18n";
import type { NavTarget } from "@/lib/types";
import { cn } from "@/lib/utils";

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function logLevelClass(level: string): string {
  if (level === "ERROR" || level === "CRITICAL") return "text-destructive";
  if (level === "WARNING") return "text-status-warning";
  if (level === "DEBUG") return "text-muted-foreground";
  return "text-foreground";
}

export function OverviewView({
  onOpenRule,
  onOpenDriver,
  onNavigateTarget,
}: {
  onOpenRule: (ruleId: string) => void;
  onOpenDriver: (instanceId: string) => void;
  onNavigateTarget: (target: NavTarget) => void;
}) {
  const { lang, t } = useI18n();
  const {
    data,
    streamState,
    loadingData,
    liveLogs,
    latestMessage,
    refreshAll,
  } = useAppData();
  const [selectedNode, setSelectedNode] = React.useState<string | null>(null);
  const [restartingId, setRestartingId] = React.useState("");

  const isInitialLoading = loadingData && !data.summary;
  const summary = data.summary;

  const totals = summary?.metrics.totals ?? {
    recv: 0,
    sent: 0,
    failures: 0,
    timeouts: 0,
    reloads: 0,
    restarts: 0,
  };
  const counts = summary?.counts ?? {
    rules: data.rules.length,
    drivers: Object.keys(data.drivers).length,
    drivers_healthy: 0,
    plugins: Object.keys(data.plugins).length,
    plugins_enabled: 0,
  };

  const liveLabel =
    streamState === "connected"
      ? t("liveConnected")
      : streamState === "reconnecting"
        ? t("liveReconnecting")
        : t("liveOffline");

  const statusDotClass =
    streamState === "connected"
      ? "bg-status-healthy"
      : streamState === "reconnecting"
        ? "bg-status-warning animate-pulse"
        : "bg-muted-foreground";

  const driverList = Object.entries(data.drivers);
  const driverEntries = driverList.filter(
    ([id]) => !selectedNode || id === selectedNode,
  );
  const uniquePlatformCount = React.useMemo(
    () => new Set(driverList.map(([, st]) => st.platform)).size,
    [driverList],
  );
  const unhealthyDriverCount = React.useMemo(
    () =>
      driverList.filter(
        ([, st]) => st.health === "unhealthy" || st.health === "error",
      ).length,
    [driverList],
  );
  const driverHealthPct =
    counts.drivers > 0
      ? clampPct((counts.drivers_healthy / counts.drivers) * 100)
      : 0;

  const pluginEntries = Object.entries(data.plugins);
  const pluginErrorCount = React.useMemo(
    () => pluginEntries.filter(([, p]) => p.state === "ERROR").length,
    [pluginEntries],
  );

  const totalThroughput = totals.recv + totals.sent;
  const recvSharePct =
    totalThroughput > 0 ? clampPct((totals.recv / totalThroughput) * 100) : 0;
  const fanoutText =
    totals.recv > 0 ? `1:${(totals.sent / totals.recv).toFixed(1)}` : "—";

  const totalIssues = totals.failures + totals.timeouts;
  const totalAttempts = totals.sent + totalIssues;
  const deliveryRateRaw =
    totalAttempts > 0 ? (totals.sent / totalAttempts) * 100 : 100;
  const deliverySuccessPct = clampPct(deliveryRateRaw);
  const deliveryRateDisplay =
    deliveryRateRaw >= 99.95
      ? "100"
      : deliveryRateRaw.toFixed(1);

  const byPlatformEntries = React.useMemo(
    () => Object.entries(summary?.metrics.by_platform ?? {}),
    [summary?.metrics.by_platform],
  );

  const chartData = React.useMemo(
    () =>
      byPlatformEntries
        .map(([platform, stat]) => ({
          platform,
          recv: stat.recv,
          sent: stat.sent,
        }))
        .sort((a, b) => b.recv + b.sent - (a.recv + a.sent))
        .slice(0, 8),
    [byPlatformEntries],
  );

  const topPlatformEntry = React.useMemo(() => {
    if (chartData.length === 0) return null;
    const top = chartData[0];
    const total = top.recv + top.sent;
    return total > 0 ? { platform: top.platform, total } : null;
  }, [chartData]);

  const platformIssues = React.useMemo(
    () =>
      byPlatformEntries
        .map(([platform, stat]) => ({
          platform,
          failures: stat.failures,
          timeouts: stat.timeouts,
          total: stat.failures + stat.timeouts,
        }))
        .filter((item) => item.total > 0)
        .sort((a, b) => b.total - a.total),
    [byPlatformEntries],
  );

  const chartConfig = React.useMemo<ChartConfig>(
    () => ({
      recv: { label: t("recvShort"), color: "var(--chart-2)" },
      sent: { label: t("sentShort"), color: "var(--chart-4)" },
    }),
    [t],
  );

  const ruleStats = React.useMemo(() => {
    const byRule = summary?.metrics.by_rule ?? {};
    let connectCount = 0;
    let forwardCount = 0;
    let channelRefs = 0;
    let totalHits = 0;

    const ranked = data.rules.map((rule, index) => {
      const id = String(rule.id || `rule-${index + 1}`);
      const isConnect = rule.type === "connect";
      if (isConnect) {
        connectCount += 1;
        channelRefs += Object.keys(rule.channels || {}).length;
      } else {
        forwardCount += 1;
        channelRefs +=
          Object.keys(rule.from || {}).length +
          Object.keys(rule.to || {}).length;
      }
      const hits = byRule[id] ?? 0;
      totalHits += hits;
      const ruleChannels = isConnect
        ? Object.keys(rule.channels || {}).length
        : Object.keys(rule.from || {}).length +
          Object.keys(rule.to || {}).length;
      return {
        id,
        rawId: rule.id ? String(rule.id) : "",
        type: isConnect ? ("connect" as const) : ("forward" as const),
        channelCount: ruleChannels,
        hits,
        index,
      };
    });

    ranked.sort((a, b) => b.hits - a.hits || a.index - b.index);
    const maxHits = ranked.reduce((m, r) => Math.max(m, r.hits), 0);

    return {
      connectCount,
      forwardCount,
      channelRefs,
      totalHits,
      maxHits,
      topRules: ranked.slice(0, 6),
    };
  }, [data.rules, summary?.metrics.by_rule]);

  const logAlerts = React.useMemo(() => {
    let errors = 0;
    let warnings = 0;
    for (const entry of liveLogs) {
      if (entry.level === "ERROR" || entry.level === "CRITICAL") errors += 1;
      else if (entry.level === "WARNING") warnings += 1;
    }
    return { errors, warnings };
  }, [liveLogs]);

  const recentLogs = React.useMemo(
    () => liveLogs.slice(-6).reverse(),
    [liveLogs],
  );

  const globalCfg = (data.config.global || {}) as Record<string, unknown>;
  const cmdPrefix = String(globalCfg.command_prefix ?? "nb");
  const sendTimeout = globalCfg.send_timeout;

  async function handleRestart(id: string) {
    setRestartingId(id);
    try {
      await api.restartDriver(id);
      toast.success(`${t("driverRestarted")}: ${id}`);
      await refreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("actionFailed"));
    } finally {
      setRestartingId("");
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Header Bar */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">
              {t("navOverview")}
            </h1>
            {summary?.version && (
              <Badge variant="secondary" className="font-mono">
                v{summary.version}
              </Badge>
            )}
            {summary?.commit_hash && (
              <Badge
                variant="outline"
                className="font-mono text-muted-foreground"
              >
                {summary.commit_hash.slice(0, 7)}
              </Badge>
            )}
            {summary?.is_dev && (
              <Badge variant="outline">{t("devBuild")}</Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">{t("overviewDesc")}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="h-9 gap-1.5 px-3 text-xs">
            <span className={cn("size-2 rounded-full", statusDotClass)} />
            <span>{liveLabel}</span>
          </Badge>
          <Badge
            variant="outline"
            className="h-9 gap-1.5 px-3 font-mono text-xs tabular-nums"
          >
            <ClockIcon data-icon="inline-start" />
            <span>{formatUptime(lang, summary?.uptime_seconds ?? 0)}</span>
          </Badge>
          <Button
            variant="outline"
            disabled={loadingData}
            onClick={() => void refreshAll()}
          >
            {loadingData ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <RefreshCwIcon data-icon="inline-start" />
            )}
            {t("refresh")}
          </Button>
        </div>
      </div>

      {/* Primary KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* Card 1: Drivers & Plugins Health */}
        <Card size="sm" className="flex flex-col">
          <CardHeader>
            <CardDescription>{t("statDrivers")}</CardDescription>
            <CardTitle className="font-mono text-2xl font-semibold tabular-nums">
              {isInitialLoading ? (
                <Skeleton className="h-8 w-24" />
              ) : (
                <>
                  {counts.drivers_healthy}
                  <span className="ml-1 text-sm font-normal text-muted-foreground">
                    / {counts.drivers}
                  </span>
                </>
              )}
            </CardTitle>
            <CardAction>
              {isInitialLoading ? (
                <Skeleton className="h-5 w-16 rounded-full" />
              ) : unhealthyDriverCount > 0 ? (
                <Badge variant="destructive">
                  {unhealthyDriverCount} {t("issuesCount")}
                </Badge>
              ) : counts.drivers > 0 &&
                counts.drivers_healthy === counts.drivers ? (
                <Badge variant="secondary" className="gap-1.5">
                  <span className="size-1.5 rounded-full bg-status-healthy" />
                  {t("allHealthy")}
                </Badge>
              ) : (
                <Badge variant="outline" className="gap-1.5">
                  <span className="size-1.5 rounded-full bg-status-warning" />
                  {counts.drivers_healthy}/{counts.drivers}
                </Badge>
              )}
            </CardAction>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col gap-3">
            {isInitialLoading ? (
              <Skeleton className="h-6 w-full" />
            ) : (
              <>
                <Progress value={driverHealthPct} />
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span className="tabular-nums">
                    {uniquePlatformCount} {t("platformsCount")}
                  </span>
                  <span
                    className={cn(
                      "tabular-nums",
                      pluginErrorCount > 0 && "font-medium text-destructive",
                    )}
                  >
                    {t("statPlugins")}: {counts.plugins_enabled}/
                    {counts.plugins}
                  </span>
                </div>
              </>
            )}
          </CardContent>
          <CardFooter className="justify-between text-xs text-muted-foreground tabular-nums">
            <span>
              {t("statRestarts")}:{" "}
              <span className="font-mono font-medium text-foreground">
                {totals.restarts}
              </span>
            </span>
            <span>
              {t("statReloads")}:{" "}
              <span className="font-mono font-medium text-foreground">
                {totals.reloads}
              </span>
            </span>
          </CardFooter>
        </Card>

        {/* Card 2: Message Throughput */}
        <Card size="sm" className="flex flex-col">
          <CardHeader>
            <CardDescription>{t("statThroughput")}</CardDescription>
            <CardTitle className="font-mono text-2xl font-semibold tabular-nums">
              {isInitialLoading ? (
                <Skeleton className="h-8 w-24" />
              ) : (
                totalThroughput.toLocaleString()
              )}
            </CardTitle>
            <CardAction>
              <Badge variant="outline" className="font-mono tabular-nums">
                {t("fanoutRatio")} {fanoutText}
              </Badge>
            </CardAction>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col gap-3">
            {isInitialLoading ? (
              <Skeleton className="h-6 w-full" />
            ) : (
              <>
                <Progress value={recvSharePct} />
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1 text-muted-foreground tabular-nums">
                    <ArrowDownLeftIcon className="size-3.5" />
                    {t("recvShort")}{" "}
                    <span className="font-mono font-medium text-foreground">
                      {totals.recv.toLocaleString()}
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1 text-muted-foreground tabular-nums">
                    <ArrowUpRightIcon className="size-3.5" />
                    {t("sentShort")}{" "}
                    <span className="font-mono font-medium text-foreground">
                      {totals.sent.toLocaleString()}
                    </span>
                  </span>
                </div>
              </>
            )}
          </CardContent>
          <CardFooter className="justify-between text-xs text-muted-foreground">
            {topPlatformEntry ? (
              <>
                <span>{t("topPlatform")}</span>
                <span className="inline-flex items-center gap-1.5 font-mono font-medium text-foreground tabular-nums">
                  <PlatformIcon
                    platform={topPlatformEntry.platform}
                    className="size-3.5"
                  />
                  <span>{topPlatformEntry.platform}</span>
                  <span className="text-muted-foreground">
                    ({topPlatformEntry.total.toLocaleString()})
                  </span>
                </span>
              </>
            ) : (
              <span>{t("noTraffic")}</span>
            )}
          </CardFooter>
        </Card>

        {/* Card 3: Delivery Reliability */}
        <Card size="sm" className="flex flex-col">
          <CardHeader>
            <CardDescription>{t("statReliability")}</CardDescription>
            <CardTitle
              className={cn(
                "font-mono text-2xl font-semibold tabular-nums",
                !isInitialLoading && deliveryRateRaw < 95 && "text-destructive",
              )}
            >
              {isInitialLoading ? (
                <Skeleton className="h-8 w-20" />
              ) : (
                `${deliveryRateDisplay}%`
              )}
            </CardTitle>
            <CardAction>
              {isInitialLoading ? (
                <Skeleton className="h-5 w-16 rounded-full" />
              ) : totalIssues > 0 ? (
                <Badge variant="destructive" className="tabular-nums">
                  {totalIssues} {t("issuesCount")}
                </Badge>
              ) : (
                <Badge variant="secondary" className="gap-1.5">
                  <span className="size-1.5 rounded-full bg-status-healthy" />
                  {t("allHealthy")}
                </Badge>
              )}
            </CardAction>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col gap-3">
            {isInitialLoading ? (
              <Skeleton className="h-6 w-full" />
            ) : (
              <>
                <Progress value={deliverySuccessPct} />
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums">
                  <span
                    className={cn(
                      totals.failures > 0 && "font-medium text-destructive",
                    )}
                  >
                    {totals.failures.toLocaleString()} {t("failuresShort")}
                  </span>
                  <span
                    className={cn(
                      totals.timeouts > 0 && "font-medium text-status-warning",
                    )}
                  >
                    {totals.timeouts.toLocaleString()} {t("timeoutsShort")}
                  </span>
                </div>
              </>
            )}
          </CardContent>
          <CardFooter className="justify-between text-xs text-muted-foreground">
            <span>{t("logAlertsLabel")}</span>
            <span className="flex items-center gap-2 font-mono tabular-nums">
              <span
                className={cn(
                  logAlerts.errors > 0
                    ? "font-medium text-destructive"
                    : "text-foreground",
                )}
              >
                {logAlerts.errors} ERR
              </span>
              <span
                className={cn(
                  logAlerts.warnings > 0
                    ? "font-medium text-status-warning"
                    : "text-foreground",
                )}
              >
                {logAlerts.warnings} WARN
              </span>
            </span>
          </CardFooter>
        </Card>

        {/* Card 4: Routing & Storage */}
        <Card size="sm" className="flex flex-col">
          <CardHeader>
            <CardDescription>{t("statRoutingAndDb")}</CardDescription>
            <CardTitle className="font-mono text-2xl font-semibold tabular-nums">
              {isInitialLoading ? (
                <Skeleton className="h-8 w-20" />
              ) : (
                <>
                  {counts.rules.toLocaleString()}
                  <span className="ml-1.5 font-sans text-sm font-normal text-muted-foreground">
                    {t("rulesUnit")}
                  </span>
                </>
              )}
            </CardTitle>
            <CardAction>
              <Badge variant="outline" className="font-mono tabular-nums">
                {ruleStats.totalHits.toLocaleString()} {t("hits")}
              </Badge>
            </CardAction>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col gap-3">
            {isInitialLoading ? (
              <Skeleton className="h-6 w-full" />
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="secondary" className="gap-1 tabular-nums">
                    <ArrowLeftRightIcon data-icon="inline-start" />
                    {t("typeConnect")} {ruleStats.connectCount}
                  </Badge>
                  <Badge variant="outline" className="gap-1 tabular-nums">
                    <ArrowRightIcon data-icon="inline-start" />
                    {t("typeForward")} {ruleStats.forwardCount}
                  </Badge>
                </div>
                <div className="text-xs text-muted-foreground tabular-nums">
                  {ruleStats.channelRefs} {t("channelsUnit")}
                </div>
              </>
            )}
          </CardContent>
          <CardFooter className="justify-between text-xs text-muted-foreground tabular-nums">
            <span>
              {t("dbMessageMappings")}:{" "}
              <span className="font-mono font-medium text-foreground">
                {summary?.db ? summary.db.message_mappings.toLocaleString() : "—"}
              </span>
            </span>
            <span>
              {t("dbUserBindings")}:{" "}
              <span className="font-mono font-medium text-foreground">
                {summary?.db ? summary.db.user_bindings.toLocaleString() : "—"}
              </span>
            </span>
          </CardFooter>
        </Card>
      </div>

      {/* Topology Graph */}
      <TopologyGraph
        drivers={data.drivers}
        rules={data.rules}
        selectedNode={selectedNode}
        latestMessage={latestMessage}
        onSelectNode={setSelectedNode}
        onOpenRule={onOpenRule}
      />

      {/* Driver Health Table + Platform Traffic Chart */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle>{t("driverHealthTitle")}</CardTitle>
            <CardDescription>{t("driverHealthDesc")}</CardDescription>
            <CardAction className="flex items-center gap-2">
              {selectedNode && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setSelectedNode(null)}
                >
                  <span className="font-mono">{selectedNode}</span>
                  <XIcon data-icon="inline-end" />
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => onNavigateTarget("runtime:drivers")}
              >
                {t("manageDrivers")}
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent>
            {isInitialLoading ? (
              <div className="flex flex-col gap-3">
                {[0, 1, 2].map((idx) => (
                  <Skeleton key={idx} className="h-10 w-full" />
                ))}
              </div>
            ) : driverEntries.length === 0 ? (
              <Empty className="border">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <CpuIcon />
                  </EmptyMedia>
                  <EmptyTitle>{t("noDrivers")}</EmptyTitle>
                  <EmptyDescription>{t("noDriversDesc")}</EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("colInstance")}</TableHead>
                    <TableHead>{t("colPlatform")}</TableHead>
                    <TableHead>{t("colHealth")}</TableHead>
                    <TableHead className="text-right">
                      {t("colTraffic")}
                    </TableHead>
                    <TableHead className="text-right">
                      {t("colRestarts")}
                    </TableHead>
                    <TableHead className="text-right">
                      {t("colAction")}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {driverEntries.map(([id, st]) => {
                    const inst = summary?.metrics.by_instance[id];
                    return (
                      <TableRow key={id}>
                        <TableCell>
                          <div className="flex flex-col">
                            <span className="font-mono text-xs font-medium">
                              {id}
                            </span>
                            <span className="font-mono text-[11px] text-muted-foreground">
                              {st.state}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <PlatformIcon
                              platform={st.platform}
                              className="size-4"
                            />
                            <span className="font-mono text-xs">
                              {st.platform}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1.5">
                            <HealthBadge health={st.health} />
                            {st.error && (
                              <Popover>
                                <PopoverTrigger
                                  render={
                                    <Button
                                      variant="ghost"
                                      size="icon-xs"
                                      className="text-destructive"
                                      aria-label={t("errorDetails")}
                                    />
                                  }
                                >
                                  <AlertTriangleIcon />
                                </PopoverTrigger>
                                <PopoverContent className="w-80">
                                  <PopoverHeader>
                                    <PopoverTitle>{id}</PopoverTitle>
                                    <PopoverDescription className="break-all font-mono text-xs">
                                      {st.error}
                                    </PopoverDescription>
                                  </PopoverHeader>
                                </PopoverContent>
                              </Popover>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs tabular-nums">
                          {inst ? (
                            <span className="text-muted-foreground">
                              <span className="text-foreground">
                                ↓{inst.recv.toLocaleString()}
                              </span>
                              {" / "}
                              <span className="text-foreground">
                                ↑{inst.sent.toLocaleString()}
                              </span>
                            </span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs tabular-nums">
                          {st.restart_count}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="inline-flex items-center gap-1">
                            <Tooltip>
                              <TooltipTrigger
                                render={
                                  <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    aria-label={t("editConfig")}
                                    onClick={() => onOpenDriver(id)}
                                  />
                                }
                              >
                                <PencilIcon />
                              </TooltipTrigger>
                              <TooltipContent>{t("editConfig")}</TooltipContent>
                            </Tooltip>
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={restartingId === id}
                              onClick={() => void handleRestart(id)}
                            >
                              {restartingId === id ? (
                                <Spinner data-icon="inline-start" />
                              ) : (
                                <RotateCwIcon data-icon="inline-start" />
                              )}
                              {t("quickRestart")}
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card className="flex flex-col lg:col-span-5">
          <CardHeader>
            <CardTitle>{t("platformTrafficTitle")}</CardTitle>
            <CardDescription>{t("platformTrafficDesc")}</CardDescription>
          </CardHeader>
          <CardContent className="flex-1">
            {chartData.length === 0 ? (
              <Empty className="border">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <BarChart3Icon />
                  </EmptyMedia>
                  <EmptyTitle>{t("noTraffic")}</EmptyTitle>
                  <EmptyDescription>{t("noTrafficDesc")}</EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <ChartContainer config={chartConfig} className="h-[260px] w-full">
                <BarChart data={chartData} margin={{ left: -12, right: 8 }}>
                  <CartesianGrid vertical={false} />
                  <XAxis
                    dataKey="platform"
                    tickLine={false}
                    axisLine={false}
                    tickMargin={8}
                  />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    allowDecimals={false}
                  />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <ChartLegend content={<ChartLegendContent />} />
                  <Bar
                    dataKey="recv"
                    fill="var(--color-recv)"
                    radius={[4, 4, 0, 0]}
                  />
                  <Bar
                    dataKey="sent"
                    fill="var(--color-sent)"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ChartContainer>
            )}
          </CardContent>
          {platformIssues.length > 0 && (
            <CardFooter className="flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-muted-foreground">
                {t("platformIssuesTitle")}:
              </span>
              {platformIssues.map((item) => (
                <Badge
                  key={item.platform}
                  variant={item.failures > 0 ? "destructive" : "outline"}
                  className="gap-1.5 font-mono text-xs tabular-nums"
                >
                  <PlatformIcon
                    platform={item.platform}
                    className="size-3.5"
                  />
                  <span>{item.platform}</span>
                  <span>
                    {item.failures}F / {item.timeouts}T
                  </span>
                </Badge>
              ))}
            </CardFooter>
          )}
        </Card>
      </div>

      {/* System / Storage / Plugins + Top Active Rules */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-6">
          <CardHeader>
            <CardTitle>{t("systemStatusTitle")}</CardTitle>
            <CardDescription>{t("systemStatusDesc")}</CardDescription>
            <CardAction>
              <Button
                variant="outline"
                size="sm"
                onClick={() => onNavigateTarget("settings")}
              >
                <SettingsIcon data-icon="inline-start" />
                {t("navSettings")}
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {/* Config & Runtime Info */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1 rounded-lg border bg-muted/30 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                    <FileCode2Icon className="size-3.5" />
                    {t("configFileLabel")}
                  </span>
                  <Badge variant="outline" className="font-mono text-[10px]">
                    {data.configFormat.toUpperCase()}
                  </Badge>
                </div>
                <span
                  className="truncate font-mono text-xs font-medium"
                  title={summary?.config_path || data.configPath || ""}
                >
                  {summary?.config_path || data.configPath || "—"}
                </span>
              </div>

              <div className="flex flex-col gap-1 rounded-lg border bg-muted/30 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                    <ArrowLeftRightIcon className="size-3.5" />
                    {t("rulesFileLabel")}
                  </span>
                  <Badge variant="outline" className="font-mono text-[10px]">
                    {data.rulesFormat.toUpperCase()}
                  </Badge>
                </div>
                <span
                  className="truncate font-mono text-xs font-medium"
                  title={data.rulesPath || ""}
                >
                  {data.rulesPath || "—"}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <Badge variant="secondary" className="font-mono">
                command_prefix: /{cmdPrefix}
              </Badge>
              {sendTimeout !== undefined && (
                <Badge variant="outline" className="font-mono tabular-nums">
                  send_timeout: {String(sendTimeout)}s
                </Badge>
              )}
            </div>

            <Separator />

            {/* Database Mappings */}
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center gap-1.5 text-xs font-medium">
                <DatabaseIcon className="size-3.5 text-muted-foreground" />
                <span>{t("dbStatsTitle")}</span>
              </div>
              {isInitialLoading ? (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {[0, 1, 2, 3].map((idx) => (
                    <Skeleton key={idx} className="h-14 w-full" />
                  ))}
                </div>
              ) : summary?.db ? (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div className="flex flex-col gap-0.5 rounded-lg border p-2.5">
                    <span className="truncate text-xs text-muted-foreground">
                      {t("dbMessageMappings")}
                    </span>
                    <span className="font-mono text-lg font-semibold tabular-nums">
                      {summary.db.message_mappings.toLocaleString()}
                    </span>
                  </div>
                  <div className="flex flex-col gap-0.5 rounded-lg border p-2.5">
                    <span className="truncate text-xs text-muted-foreground">
                      {t("dbUserMappings")}
                    </span>
                    <span className="font-mono text-lg font-semibold tabular-nums">
                      {summary.db.user_mappings.toLocaleString()}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigateTarget("activity:bindings")}
                    className="flex flex-col gap-0.5 rounded-lg border p-2.5 text-left transition-colors outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="truncate text-xs text-muted-foreground">
                      {t("dbUserBindings")}
                    </span>
                    <span className="font-mono text-lg font-semibold tabular-nums">
                      {summary.db.user_bindings.toLocaleString()}
                    </span>
                  </button>
                  <div className="flex flex-col gap-0.5 rounded-lg border p-2.5">
                    <span className="truncate text-xs text-muted-foreground">
                      {t("dbBindingCodes")}
                    </span>
                    <span className="font-mono text-lg font-semibold tabular-nums">
                      {summary.db.binding_codes.toLocaleString()}
                    </span>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {t("dbUnavailable")}
                </p>
              )}
            </div>

            <Separator />

            {/* General Plugins */}
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                  <PuzzleIcon className="size-3.5 text-muted-foreground" />
                  <span>{t("pluginsSectionTitle")}</span>
                  <Badge
                    variant="secondary"
                    className="font-mono text-[11px] tabular-nums"
                  >
                    {counts.plugins_enabled}/{counts.plugins}
                  </Badge>
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onNavigateTarget("runtime:plugins")}
                >
                  {t("managePlugins")}
                </Button>
              </div>
              {pluginEntries.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  {t("noPlugins")}
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {pluginEntries.map(([name, st]) => (
                    <div
                      key={name}
                      className="inline-flex items-center gap-2 rounded-md border bg-muted/30 px-2.5 py-1.5 text-xs"
                    >
                      <span className="font-mono font-medium">{name}</span>
                      <span className="font-mono text-muted-foreground">
                        v{st.version}
                      </span>
                      <PluginStateBadge state={st.state} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-6">
          <CardHeader>
            <CardTitle>{t("topRulesTitle")}</CardTitle>
            <CardDescription>{t("topRulesDesc")}</CardDescription>
            <CardAction>
              <Button
                variant="outline"
                size="sm"
                onClick={() => onNavigateTarget("rules")}
              >
                {t("manageRules")}
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent>
            {isInitialLoading ? (
              <div className="flex flex-col gap-2.5">
                {[0, 1, 2, 3].map((idx) => (
                  <Skeleton key={idx} className="h-14 w-full" />
                ))}
              </div>
            ) : ruleStats.topRules.length === 0 ? (
              <Empty className="border">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <ArrowLeftRightIcon />
                  </EmptyMedia>
                  <EmptyTitle>{t("noRules")}</EmptyTitle>
                  <EmptyDescription>{t("noRulesDesc")}</EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <ItemGroup className="gap-2.5">
                {ruleStats.topRules.map((rule) => {
                  const pct =
                    ruleStats.maxHits > 0
                      ? clampPct((rule.hits / ruleStats.maxHits) * 100)
                      : 0;
                  return (
                    <Item
                      key={rule.id}
                      variant="outline"
                      size="sm"
                      className="flex-col items-stretch gap-2"
                    >
                      <div className="flex items-center gap-2">
                        <ItemContent className="min-w-0">
                          <ItemTitle className="w-full min-w-0">
                            <Badge
                              variant={
                                rule.type === "connect"
                                  ? "secondary"
                                  : "outline"
                              }
                              className="shrink-0 gap-1"
                            >
                              {rule.type === "connect" ? (
                                <ArrowLeftRightIcon data-icon="inline-start" />
                              ) : (
                                <ArrowRightIcon data-icon="inline-start" />
                              )}
                              {rule.type === "connect"
                                ? t("typeConnect")
                                : t("typeForward")}
                            </Badge>
                            <span className="truncate font-mono text-xs">
                              {rule.id}
                            </span>
                          </ItemTitle>
                          <ItemDescription className="text-xs tabular-nums">
                            {rule.channelCount} {t("channelsUnit")} ·{" "}
                            {t("hits")}:{" "}
                            <span className="font-mono font-medium text-foreground">
                              {rule.hits.toLocaleString()}
                            </span>
                          </ItemDescription>
                        </ItemContent>
                        <ItemActions className="shrink-0">
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={!rule.rawId}
                            onClick={() => onOpenRule(rule.rawId)}
                          >
                            <PencilIcon data-icon="inline-start" />
                            {t("edit")}
                          </Button>
                        </ItemActions>
                      </div>
                      <Progress value={pct} />
                    </Item>
                  );
                })}
              </ItemGroup>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Live Activity & Recent Logs Snapshot */}
      <Card>
        <CardHeader>
          <CardTitle>{t("recentActivityTitle")}</CardTitle>
          <CardDescription>{t("recentActivityDesc")}</CardDescription>
          <CardAction className="flex flex-wrap items-center gap-2">
            {logAlerts.errors > 0 && (
              <Badge variant="destructive" className="font-mono tabular-nums">
                {logAlerts.errors} ERR
              </Badge>
            )}
            {logAlerts.warnings > 0 && (
              <Badge
                variant="outline"
                className="font-mono text-status-warning tabular-nums"
              >
                {logAlerts.warnings} WARN
              </Badge>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => onNavigateTarget("activity:logs")}
            >
              <TerminalIcon data-icon="inline-start" />
              {t("viewAllLogs")}
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {latestMessage && (
            <Item variant="muted" size="sm">
              <ItemContent className="min-w-0 gap-1">
                <ItemTitle className="w-full min-w-0 text-xs">
                  <Badge variant="secondary" className="shrink-0 gap-1.5">
                    <span className="size-1.5 rounded-full bg-status-healthy" />
                    {t("latestBridgeMsg")}
                  </Badge>
                  <PlatformIcon
                    platform={latestMessage.platform}
                    className="size-3.5 shrink-0"
                  />
                  <span className="font-mono font-medium">
                    {latestMessage.instance_id}
                  </span>
                  <span className="text-muted-foreground">·</span>
                  <span className="truncate font-normal text-muted-foreground">
                    {latestMessage.user}
                  </span>
                </ItemTitle>
                <ItemDescription className="truncate text-xs text-foreground">
                  {latestMessage.text}
                </ItemDescription>
              </ItemContent>
            </Item>
          )}

          {recentLogs.length === 0 ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <TerminalIcon />
                </EmptyMedia>
                <EmptyTitle>{t("noLogs")}</EmptyTitle>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="flex flex-col gap-0.5 rounded-lg border bg-muted/20 p-2 font-mono text-xs leading-relaxed">
              {recentLogs.map((entry) => {
                const shortLvl =
                  entry.level === "WARNING"
                    ? "WARN"
                    : entry.level === "CRITICAL"
                      ? "CRIT"
                      : entry.level.slice(0, 5);
                return (
                  <div
                    key={entry.seq}
                    className="grid grid-cols-[64px_48px_minmax(70px,130px)_1fr] items-baseline gap-2 rounded px-1.5 py-0.5 hover:bg-muted/60"
                  >
                    <span className="text-muted-foreground tabular-nums">
                      {(entry.ts || "").slice(11, 19)}
                    </span>
                    <span
                      className={cn(
                        "font-semibold",
                        logLevelClass(entry.level),
                      )}
                    >
                      {shortLvl}
                    </span>
                    <span className="truncate text-muted-foreground">
                      {entry.name || entry.source}
                    </span>
                    <span className="truncate text-foreground">
                      {entry.message}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
