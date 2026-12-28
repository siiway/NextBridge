import { useMemo, useState } from "react";
import { ClockIcon, RefreshCwIcon } from "lucide-react";
import { PageHeader } from "@/components/common/PageHeader";
import { TopologyGraph } from "@/components/topology-graph";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAppData } from "@/context/app-data-context";
import { useI18n } from "@/context/i18n-context";
import { formatUptime } from "@/lib/i18n";
import type { NavTarget } from "@/lib/types";
import { dashboardMetrics } from "@/pages/dashboard/metrics";
import { Statistics, PlatformTraffic } from "@/pages/dashboard/traffic";
import { DriverHealth } from "@/pages/dashboard/driver-health";
import { ActiveRules, LiveActivity, SystemStatus } from "@/pages/dashboard/details";

export function OverviewView({
  onOpenRule,
  onOpenDriver,
  onNavigateTarget,
}: {
  onOpenRule: (ruleId: string) => void;
  onOpenDriver: (instanceId: string) => void;
  onNavigateTarget: (target: NavTarget) => void;
}) {
  const { t, lang } = useI18n();
  const { data, loadingData, streamState, refreshAll, latestMessage, liveLogs } = useAppData();
  const { summary } = data;
  const loading = loadingData && !summary;
  const metrics = useMemo(() => dashboardMetrics(data), [data]);
  const [section, setSection] = useState("drivers");
  const [selectedNode, setSelectedNode] = useState<string | null>(null);
  const alerts = useMemo(
    () => ({
      errors: liveLogs.filter((log) => log.level === "ERROR" || log.level === "CRITICAL").length,
      warnings: liveLogs.filter((log) => log.level === "WARNING").length,
    }),
    [liveLogs],
  );

  function selectNode(id: string | null) {
    setSelectedNode(id);
    setSection("drivers");
  }

  return (
    <div className="@container/dashboard flex min-w-0 flex-col gap-6">
      <PageHeader
        title={t("navOverview")}
        description={t("overviewDesc")}
        actions={
          <>
            {summary?.version && <Badge variant="secondary">v{summary.version}</Badge>}
            {summary?.commit_hash && (
              <Badge variant="outline" title={summary.commit_hash}>
                {summary.commit_hash.slice(0, 7)}
              </Badge>
            )}
            {summary?.is_dev && <Badge variant="outline">{t("devBuild")}</Badge>}
            <Badge
              className="sm:hidden"
              variant={
                streamState === "connected"
                  ? "success"
                  : streamState === "reconnecting"
                    ? "warning"
                    : "outline"
              }
            >
              {t(
                streamState === "connected"
                  ? "liveConnected"
                  : streamState === "reconnecting"
                    ? "liveReconnecting"
                    : "liveOffline",
              )}
            </Badge>
            <Badge variant="outline" className="tabular-nums">
              <ClockIcon data-icon="inline-start" />
              {formatUptime(lang, summary?.uptime_seconds ?? 0)}
            </Badge>
            <Button variant="outline" size="sm" disabled={loadingData} onClick={() => void refreshAll()}>
              {loadingData ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <RefreshCwIcon data-icon="inline-start" />
              )}{" "}
              {t("refresh")}
            </Button>
          </>
        }
      />

      <Statistics metrics={metrics} loading={loading} />
      <div className="grid gap-4 @min-[53rem]/dashboard:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
        <TopologyGraph
          drivers={data.drivers}
          rules={data.rules}
          selectedNode={selectedNode}
          onSelectNode={selectNode}
          latestMessage={latestMessage}
          onOpenRule={onOpenRule}
        />
        <PlatformTraffic metrics={metrics} loading={loading} />
      </div>

      <Card>
        <Tabs value={section} onValueChange={setSection} className="min-w-0 gap-4">
          <TabsList className="mx-4 max-w-[calc(100%-2rem)]">
            <TabsTrigger value="drivers">{t("tabDrivers")}</TabsTrigger>
            <TabsTrigger value="rules">{t("navRules")}</TabsTrigger>
            <TabsTrigger value="activity">
              {t("navActivity")}
              {alerts.errors + alerts.warnings > 0 && (
                <Badge
                  className="hidden @md/dashboard:inline-flex"
                  variant={alerts.errors ? "destructive" : "warning"}
                >
                  {alerts.errors + alerts.warnings}
                </Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="system">{lang === "zh" ? "系统" : "System"}</TabsTrigger>
          </TabsList>
          <TabsContent value="drivers">
            <DriverHealth
              selectedNode={selectedNode}
              onClear={() => selectNode(null)}
              onManage={() => onNavigateTarget("runtime:drivers")}
              onOpenDriver={onOpenDriver}
              metrics={metrics}
            />
          </TabsContent>
          <TabsContent value="rules">
            <ActiveRules
              metrics={metrics}
              loading={loading}
              onManage={() => onNavigateTarget("rules")}
              onOpenRule={onOpenRule}
            />
          </TabsContent>
          <TabsContent value="activity">
            <LiveActivity {...alerts} onViewLogs={() => onNavigateTarget("activity:logs")} />
          </TabsContent>
          <TabsContent value="system">
            <SystemStatus metrics={metrics} loading={loading} onNavigateTarget={onNavigateTarget} />
          </TabsContent>
        </Tabs>
      </Card>
    </div>
  );
}
