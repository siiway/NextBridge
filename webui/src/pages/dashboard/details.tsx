import type { ReactNode } from "react";
import {
  ArrowLeftRightIcon,
  ArrowRightIcon,
  PencilIcon,
  SettingsIcon,
  TerminalIcon,
} from "lucide-react";
import { PluginStateBadge } from "@/components/config-help";
import { PlatformIcon } from "@/components/platform-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription } from "@/components/ui/empty";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { useAppData } from "@/context/app-data-context";
import { useI18n } from "@/context/i18n-context";
import type { NavTarget } from "@/lib/types";
import { cn } from "@/lib/utils";
import type { DashboardMetrics } from "./metrics";

function DetailPanel({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description: string;
  actions: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
        <div>
          <CardTitle>{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </div>
  );
}

interface DetailProps {
  metrics: DashboardMetrics;
  loading: boolean;
}

export function ActiveRules({
  metrics,
  loading,
  onManage,
  onOpenRule,
}: DetailProps & { onManage: () => void; onOpenRule: (id: string) => void }) {
  const { t } = useI18n();
  const maxHits = metrics.topRules[0]?.hits || 1;
  return (
    <DetailPanel
      title={t("topRulesTitle")}
      description={t("topRulesDesc")}
      actions={
        <Button variant="outline" size="sm" onClick={onManage}>
          {t("manageRules")}
        </Button>
      }
    >
      {loading ? (
        <Skeleton className="h-36 w-full" />
      ) : !metrics.topRules.length ? (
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
        <ol className="divide-y">
          {metrics.topRules.map((rule) => (
            <li
              key={rule.id}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 py-3 @2xl/dashboard:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
            >
              <div className="flex min-w-0 items-center gap-2">
                <Badge variant={rule.connect ? "secondary" : "outline"}>
                  {rule.connect ? (
                    <ArrowLeftRightIcon data-icon="inline-start" />
                  ) : (
                    <ArrowRightIcon data-icon="inline-start" />
                  )}
                  {t(rule.connect ? "typeConnect" : "typeForward")}
                </Badge>
                <span className="truncate font-medium" title={rule.id}>
                  {rule.id}
                </span>
              </div>
              <div className="flex flex-col gap-2 @max-2xl/dashboard:col-span-full @max-2xl/dashboard:row-start-2">
                <div className="flex justify-between gap-2 text-xs tabular-nums">
                  <span className="text-muted-foreground">
                    {rule.channels} {t("channelsUnit")}
                  </span>
                  <span>
                    {rule.hits.toLocaleString()} {t("hits")}
                  </span>
                </div>
                <Progress aria-label={`${rule.id}: ${t("hits")}`} value={(rule.hits / maxHits) * 100} />
              </div>
              <Button
                variant="ghost"
                size="sm"
                disabled={!rule.rawId}
                onClick={() => rule.rawId && onOpenRule(rule.rawId)}
              >
                <PencilIcon data-icon="inline-start" />
                {t("edit")}
              </Button>
            </li>
          ))}
        </ol>
      )}
    </DetailPanel>
  );
}

export function SystemStatus({
  metrics,
  loading,
  onNavigateTarget,
}: DetailProps & { onNavigateTarget: (target: NavTarget) => void }) {
  const { t } = useI18n();
  const { data } = useAppData();
  const { summary } = data;
  const db = summary?.db;
  const config = data.config.global as Record<string, unknown> | undefined;
  const files = [
    {
      label: t("configFileLabel"),
      format: data.configFormat,
      path: summary?.config_path || data.configPath,
    },
    {
      label: t("rulesFileLabel"),
      format: data.rulesFormat,
      path: data.rulesPath,
    },
  ];
  const plugins = Object.entries(data.plugins);
  return (
    <DetailPanel
      title={t("systemStatusTitle")}
      description={t("systemStatusDesc")}
      actions={
        <Button variant="outline" size="sm" onClick={() => onNavigateTarget("settings")}>
          <SettingsIcon data-icon="inline-start" />
          {t("navSettings")}
        </Button>
      }
    >
      <div className="grid gap-6 @2xl/dashboard:grid-cols-2 @min-[60rem]/dashboard:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-3">
          {files.map((file) => (
            <div key={file.label}>
              <h3 className="flex items-center gap-2 font-medium">
                {file.label}
                <Badge variant="outline">{file.format.toUpperCase()}</Badge>
              </h3>
              <p className="mt-1 break-all font-mono text-xs text-muted-foreground">
                {file.path || "—"}
              </p>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <Badge variant="secondary" className="max-w-full">
              <span className="truncate">command_prefix: /{String(config?.command_prefix ?? "nb")}</span>
            </Badge>
            {config?.send_timeout !== undefined && (
              <Badge variant="outline">send_timeout: {String(config.send_timeout)}s</Badge>
            )}
          </div>
          <div className="flex flex-wrap gap-3 text-xs tabular-nums">
            <span>
              {t("statRestarts")}: {summary?.metrics.totals.restarts ?? "—"}
            </span>
            <span>
              {t("statReloads")}: {summary?.metrics.totals.reloads ?? "—"}
            </span>
          </div>
        </div>
        <div className="flex flex-col gap-3">
          <h3 className="font-medium">{t("dbStatsTitle")}</h3>
          {loading ? (
            <Skeleton className="h-28 w-full" />
          ) : !db ? (
            <p className="text-muted-foreground">{t("dbUnavailable")}</p>
          ) : (
            <dl className="divide-y">
              {Object.entries({
                dbMessageMappings: db.message_mappings,
                dbUserMappings: db.user_mappings,
                dbUserBindings: db.user_bindings,
                dbBindingCodes: db.binding_codes,
              }).map(([key, count]) => (
                <div key={key} className="flex items-center justify-between gap-3 py-2">
                  <dt className="text-muted-foreground">{t(key)}</dt>
                  <dd className="tabular-nums">
                    {key === "dbUserBindings" ? (
                      <Button
                        variant="link"
                        size="sm"
                        aria-label={`${t(key)}: ${count}`}
                        onClick={() => onNavigateTarget("activity:bindings")}
                      >
                        {count.toLocaleString()}
                        <ArrowRightIcon data-icon="inline-end" />
                      </Button>
                    ) : (
                      count.toLocaleString()
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 font-medium">
              {t("pluginsSectionTitle")}
              <Badge variant={metrics.pluginError ? "destructive" : "secondary"}>
                {metrics.pluginCount}
              </Badge>
            </h3>
            <Button variant="ghost" size="sm" onClick={() => onNavigateTarget("runtime:plugins")}>
              {t("managePlugins")}
            </Button>
          </div>
          {!plugins.length && <p className="text-muted-foreground">{t("noPlugins")}</p>}
          <ul className="divide-y">
            {plugins.map(([name, plugin]) => (
              <li key={name} className="flex items-center gap-2 py-2">
                <span className="min-w-0 flex-1 truncate" title={name}>
                  {name}
                </span>
                <span className="text-xs text-muted-foreground">v{plugin.version}</span>
                <PluginStateBadge state={plugin.state} />
              </li>
            ))}
          </ul>
        </div>
      </div>
    </DetailPanel>
  );
}

export function LiveActivity({
  errors,
  warnings,
  onViewLogs,
}: {
  errors: number;
  warnings: number;
  onViewLogs: () => void;
}) {
  const { t } = useI18n();
  const { latestMessage, liveLogs } = useAppData();
  return (
    <DetailPanel
      title={t("recentActivityTitle")}
      description={t("recentActivityDesc")}
      actions={
        <>
          <span className="text-xs text-muted-foreground">{t("logAlertsLabel")}</span>
          <Badge variant={errors ? "destructive" : "outline"}>{errors} ERR</Badge>
          <Badge variant={warnings ? "warning" : "outline"}>{warnings} WARN</Badge>
          <Button variant="outline" size="sm" onClick={onViewLogs}>
            <TerminalIcon data-icon="inline-start" />
            {t("viewAllLogs")}
          </Button>
        </>
      }
    >
      {latestMessage && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg bg-muted/50 p-3">
          <Badge variant="secondary">{t("latestBridgeMsg")}</Badge>
          <PlatformIcon platform={latestMessage.platform} />
          <span className="truncate font-medium">{latestMessage.instance_id}</span>
          <span className="truncate text-muted-foreground">{latestMessage.user}</span>
          <p className="basis-full break-words [overflow-wrap:anywhere]">{latestMessage.text}</p>
        </div>
      )}
      {!liveLogs.length ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <TerminalIcon />
            </EmptyMedia>
            <EmptyTitle>{t("noLogs")}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <ol className="divide-y font-mono text-xs">
          {liveLogs
            .slice(-6)
            .reverse()
            .map((log) => (
              <li
                key={log.seq}
                className="grid grid-cols-[4rem_3rem_minmax(0,1fr)] gap-2 py-2 @2xl/dashboard:grid-cols-[4rem_3rem_8rem_minmax(0,1fr)]"
              >
                <time className="text-muted-foreground">{log.ts?.slice(11, 19)}</time>
                <span
                  className={cn(
                    "font-semibold",
                    (log.level === "ERROR" || log.level === "CRITICAL") && "text-destructive",
                    log.level === "WARNING" && "text-status-warning",
                    log.level === "DEBUG" && "text-muted-foreground",
                  )}
                >
                  {log.level === "CRITICAL"
                    ? "CRIT"
                    : log.level === "WARNING"
                      ? "WARN"
                      : log.level.slice(0, 5)}
                </span>
                <span className="truncate text-muted-foreground" title={log.name || log.source}>
                  {log.name || log.source}
                </span>
                <span className="break-all @max-2xl/dashboard:col-span-full">{log.message}</span>
              </li>
            ))}
        </ol>
      )}
    </DetailPanel>
  );
}
