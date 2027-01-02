import { ActivityIcon, ChartColumnIcon, GaugeIcon, RouteIcon, ServerIcon } from "lucide-react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { StatCard } from "@/components/common/StatCard";
import { PlatformIcon } from "@/components/platform-icon";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardHeader,
  CardContent,
  CardDescription,
  CardTitle,
  CardFooter,
} from "@/components/ui/card";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/context/i18n-context";
import type { DashboardMetrics } from "./metrics";

interface Props {
  metrics: DashboardMetrics;
  loading: boolean;
}

const compactCount = new Intl.NumberFormat(undefined, { notation: "compact" });

export function Statistics({ metrics, loading }: Props) {
  const { t } = useI18n();
  const {
    recv,
    sent,
    delivery,
    failures,
    timeouts,
    healthy,
    totalDrivers,
    unhealthy,
    totalRules,
    channels,
    hits,
  } = metrics;
  const status = unhealthy
    ? `${unhealthy} ${t("issuesCount")}`
    : totalDrivers && healthy === totalDrivers
      ? t("allHealthy")
      : "";
  return (
    <div className="grid grid-cols-2 gap-4 [overflow-wrap:anywhere] @min-[48rem]/dashboard:grid-cols-4">
      <StatCard
        icon={ActivityIcon}
        title={t("statThroughput")}
        value={recv + sent}
        loading={loading}
        subtitle={loading ? undefined : `${t("fanoutRatio")} ${metrics.fanout}`}
      />
      <StatCard
        icon={GaugeIcon}
        title={t("statReliability")}
        value={delivery}
        loading={loading}
        format={(n) => `${n >= 99.95 ? "100" : n.toFixed(1)}%`}
        subtitle={
          loading
            ? undefined
            : `${failures.toLocaleString()} ${t("failuresShort")} / ${timeouts.toLocaleString()} ${t("timeoutsShort")}`
        }
      />
      <StatCard
        icon={ServerIcon}
        title={t("statDrivers")}
        valueText={`${healthy} / ${totalDrivers}`}
        loading={loading}
        subtitle={
          loading
            ? undefined
            : [`${metrics.platformCount} ${t("platformsCount")}`, status].filter(Boolean).join(" · ")
        }
      />
      <StatCard
        icon={RouteIcon}
        title={t("statRoutingAndDb")}
        value={totalRules}
        loading={loading}
        format={(n) => `${Math.round(n).toLocaleString()} ${t("rulesUnit")}`}
        subtitle={
          loading
            ? undefined
            : `${channels.toLocaleString()} ${t("channelsUnit")} · ${hits.toLocaleString()} ${t("hits")}`
        }
      />
    </div>
  );
}

export function PlatformTraffic({ metrics, loading }: Props) {
  const { t } = useI18n();
  const { traffic, issues } = metrics;
  const top = traffic[0];
  const config = {
    recv: { label: t("recvShort"), color: "var(--chart-2)" },
    sent: { label: t("sentShort"), color: "var(--chart-1)" },
  } satisfies ChartConfig;
  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>{t("platformTrafficTitle")}</CardTitle>
        <CardDescription>{t("platformTrafficDesc")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-4">
        <dl className="grid grid-cols-2 gap-2">
          {(["recv", "sent"] as const).map((key) => (
            <div key={key}>
              <dt className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="size-2 rounded-xs" style={{ background: config[key].color }} />
                {config[key].label}
              </dt>
              <dd className="text-lg font-medium tabular-nums">
                {loading ? "—" : metrics[key].toLocaleString()}
              </dd>
            </div>
          ))}
        </dl>
        {loading ? (
          <Skeleton className="h-48 w-full" />
        ) : !top?.total ? (
          <Empty className="min-h-44 border p-3 md:p-4">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <ChartColumnIcon />
              </EmptyMedia>
              <EmptyTitle>{t("noTraffic")}</EmptyTitle>
              <EmptyDescription>{t("noTrafficDesc")}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ChartContainer
            config={config}
            className="aspect-auto w-full"
            style={{ height: Math.max(172, traffic.length * 33 + 22) }}
          >
            <BarChart
              data={traffic}
              layout="vertical"
              accessibilityLayer
              margin={{ right: 10 }}
              maxBarSize={14}
            >
              <CartesianGrid horizontal={false} />
              <XAxis
                type="number"
                tickLine={false}
                axisLine={false}
                allowDecimals={false}
                tickCount={4}
                tickFormatter={compactCount.format}
              />
              <YAxis
                type="category"
                dataKey="platform"
                tickLine={false}
                axisLine={false}
                interval={0}
                width={82}
                tickFormatter={(name) => (name.length > 10 ? name.slice(0, 9) + "…" : name)}
              />
              <ChartTooltip content={<ChartTooltipContent />} />
              <Bar
                dataKey="recv"
                fill="var(--color-recv)"
                radius={[0, 4, 4, 0]}
                isAnimationActive={false}
              />
              <Bar
                dataKey="sent"
                fill="var(--color-sent)"
                radius={[0, 4, 4, 0]}
                isAnimationActive={false}
              />
            </BarChart>
          </ChartContainer>
        )}
        {issues.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {t("platformIssuesTitle")}
            {issues.map((row) => (
              <Badge key={row.platform} variant={row.failures ? "destructive" : "warning"}>
                <PlatformIcon platform={row.platform} />
                {row.platform} {row.failures}F / {row.timeouts}T
              </Badge>
            ))}
          </div>
        )}
      </CardContent>
      {!!top?.total && (
        <CardFooter className="flex-wrap justify-between gap-2 text-xs">
          <span className="text-muted-foreground">{t("topPlatform")}</span>
          <span className="flex items-center gap-2 tabular-nums">
            <PlatformIcon platform={top.platform} />
            {top.platform} ({top.total.toLocaleString()})
          </span>
        </CardFooter>
      )}
    </Card>
  );
}
