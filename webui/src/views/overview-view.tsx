import * as React from "react";
import {
  ActivityIcon,
  AlertTriangleIcon,
  ArrowDownLeftIcon,
  ArrowLeftRightIcon,
  ArrowUpRightIcon,
  BarChart3Icon,
  ClockIcon,
  CpuIcon,
  RotateCwIcon,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { HealthBadge } from "@/components/config-help";
import { PlatformIcon } from "@/components/platform-icon";
import { TopologyGraph } from "@/components/topology-graph";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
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
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAppData } from "@/context/app-data-context";
import { useI18n } from "@/context/i18n-context";
import { api } from "@/lib/api";
import { formatUptime } from "@/lib/i18n";

export function OverviewView({
  onOpenRule,
}: {
  onOpenRule: (ruleId: string) => void;
}) {
  const { lang, t } = useI18n();
  const { data, latestMessage, refreshAll } = useAppData();
  const [selectedNode, setSelectedNode] = React.useState<string | null>(null);
  const [restartingId, setRestartingId] = React.useState("");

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

  const driverEntries = Object.entries(data.drivers).filter(
    ([id]) => !selectedNode || id === selectedNode,
  );

  const chartData = React.useMemo(
    () =>
      Object.entries(summary?.metrics.by_platform ?? {})
        .map(([platform, stat]) => ({
          platform,
          recv: stat.recv,
          sent: stat.sent,
        }))
        .sort((a, b) => b.recv + b.sent - (a.recv + a.sent))
        .slice(0, 8),
    [summary?.metrics.by_platform],
  );

  const chartConfig = React.useMemo<ChartConfig>(
    () => ({
      recv: { label: t("recvShort"), color: "var(--chart-2)" },
      sent: { label: t("sentShort"), color: "var(--chart-1)" },
    }),
    [t],
  );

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

  const kpis = [
    {
      label: t("statDrivers"),
      value: `${counts.drivers_healthy}`,
      sub: `/ ${counts.drivers}`,
      icon: ActivityIcon,
    },
    {
      label: t("statRules"),
      value: counts.rules.toLocaleString(),
      icon: ArrowLeftRightIcon,
    },
    {
      label: t("statRecv"),
      value: totals.recv.toLocaleString(),
      icon: ArrowDownLeftIcon,
    },
    {
      label: t("statSent"),
      value: totals.sent.toLocaleString(),
      icon: ArrowUpRightIcon,
    },
    {
      label: t("statIssues"),
      value: `${totals.failures}`,
      sub: `/ ${totals.timeouts}`,
      icon: AlertTriangleIcon,
      warn: totals.failures + totals.timeouts > 0,
    },
    {
      label: t("statUptime"),
      value: formatUptime(lang, summary?.uptime_seconds ?? 0),
      icon: ClockIcon,
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("navOverview")}
        </h1>
        <p className="text-sm text-muted-foreground">{t("overviewDesc")}</p>
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        {kpis.map((item) => {
          const Icon = item.icon;
          return (
            <Card key={item.label} size="sm">
              <CardHeader className="flex flex-row items-center justify-between gap-2 pb-1">
                <CardDescription className="truncate text-xs">
                  {item.label}
                </CardDescription>
                <Icon className="size-4 shrink-0 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div
                  className={`flex items-baseline gap-1 font-mono text-2xl font-semibold tabular-nums ${
                    item.warn ? "text-destructive" : ""
                  }`}
                >
                  <span>{item.value}</span>
                  {item.sub && (
                    <span className="text-sm font-normal text-muted-foreground">
                      {item.sub}
                    </span>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <TopologyGraph
        drivers={data.drivers}
        rules={data.rules}
        selectedNode={selectedNode}
        latestMessage={latestMessage}
        onSelectNode={setSelectedNode}
        onOpenRule={onOpenRule}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle>{t("driverHealthTitle")}</CardTitle>
            <CardDescription>{t("driverHealthDesc")}</CardDescription>
          </CardHeader>
          <CardContent>
            {driverEntries.length === 0 ? (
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
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("colInstance")}</TableHead>
                      <TableHead>{t("colPlatform")}</TableHead>
                      <TableHead>{t("colHealth")}</TableHead>
                      <TableHead className="text-right">{t("colRestarts")}</TableHead>
                      <TableHead className="text-right">{t("colAction")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {driverEntries.map(([id, st]) => (
                      <TableRow key={id}>
                        <TableCell className="font-mono text-xs font-medium">
                          {id}
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <PlatformIcon platform={st.platform} className="size-4" />
                            <span className="font-mono text-xs">{st.platform}</span>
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
                          {st.restart_count}
                        </TableCell>
                        <TableCell className="text-right">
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
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle>{t("platformTrafficTitle")}</CardTitle>
            <CardDescription>{t("platformTrafficDesc")}</CardDescription>
          </CardHeader>
          <CardContent>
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
                  <Bar dataKey="recv" fill="var(--color-recv)" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="sent" fill="var(--color-sent)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ChartContainer>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
