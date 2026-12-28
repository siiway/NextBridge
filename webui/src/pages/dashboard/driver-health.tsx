import { useState } from "react";
import { AlertTriangleIcon, CpuIcon, PencilIcon, RotateCwIcon, XIcon } from "lucide-react";
import { toast } from "sonner";
import { HealthBadge } from "@/components/config-help";
import { PlatformIcon } from "@/components/platform-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription } from "@/components/ui/empty";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table";
import { useAppData } from "@/context/app-data-context";
import { useI18n } from "@/context/i18n-context";
import { api } from "@/lib/api";
import type { DashboardMetrics } from "./metrics";

function Restart({ id }: { id: string }) {
  const { t } = useI18n();
  const { refreshAll } = useAppData();
  const [busy, setBusy] = useState(false);
  async function restart() {
    setBusy(true);
    try {
      await api.restartDriver(id);
      toast.success(`${t("driverRestarted")}: ${id}`);
      await refreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("actionFailed"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Button variant="outline" size="sm" disabled={busy} onClick={() => void restart()}>
      {busy ? <Spinner data-icon="inline-start" /> : <RotateCwIcon data-icon="inline-start" />}
      {t("quickRestart")}
    </Button>
  );
}

export function DriverHealth({
  selectedNode,
  onClear,
  onManage,
  onOpenDriver,
  metrics,
}: {
  selectedNode: string | null;
  onClear: () => void;
  onManage: () => void;
  onOpenDriver: (id: string) => void;
  metrics: DashboardMetrics;
}) {
  const { t } = useI18n();
  const { data, loadingData } = useAppData();
  const { summary } = data;
  const instances = Object.entries(data.drivers).filter(([id]) => !selectedNode || id === selectedNode);
  return (
    <div className="flex flex-col gap-4">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
        <div>
          <CardTitle>{t("driverHealthTitle")}</CardTitle>
          <CardDescription>{t("driverHealthDesc")}</CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {selectedNode && (
            <Button
              variant="secondary"
              size="sm"
              aria-label={`${t("topologyClear")}: ${selectedNode}`}
              onClick={onClear}
            >
              <span className="max-w-32 truncate">{selectedNode}</span>
              <XIcon data-icon="inline-end" />
            </Button>
          )}
          <Badge variant={metrics.pluginError ? "destructive" : "secondary"}>
            {t("statPlugins")}: {metrics.pluginCount}
          </Badge>
          <Button variant="outline" size="sm" onClick={onManage}>
            {t("manageDrivers")}
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {loadingData && !summary ? (
          <Skeleton className="h-36 w-full" />
        ) : !instances.length ? (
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
          <Table className="@max-[46rem]/dashboard:block">
            <TableHeader className="@max-[46rem]/dashboard:sr-only">
              <TableRow>
                <TableHead>
                  {t("colInstance")} / {t("colPlatform")}
                </TableHead>
                <TableHead>{t("colHealth")}</TableHead>
                <TableHead className="text-right">{t("colTraffic")}</TableHead>
                <TableHead className="text-right">{t("colRestarts")}</TableHead>
                <TableHead className="text-right">{t("colAction")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="@max-[46rem]/dashboard:block">
              {instances.map(([id, driver]) => {
                const stat = summary?.metrics.by_instance[id];
                return (
                  <TableRow
                    key={id}
                    className="@max-[46rem]/dashboard:grid @max-[46rem]/dashboard:grid-cols-[minmax(0,1fr)_auto] @max-[46rem]/dashboard:items-center @max-[46rem]/dashboard:py-2"
                  >
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <PlatformIcon platform={driver.platform} className="size-6" />
                        <div className="min-w-0 max-w-56">
                          <div className="truncate font-medium" title={id}>
                            {id}
                          </div>
                          <div className="truncate text-xs text-muted-foreground">
                            {driver.platform} · {driver.state}
                          </div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="@max-[46rem]/dashboard:text-right">
                      <div className="inline-flex items-center gap-1">
                        <HealthBadge health={driver.health} />
                        {driver.error && (
                          <Popover>
                            <PopoverTrigger asChild>
                              <Button variant="ghost" size="icon-sm" aria-label={t("errorDetails")}>
                                <AlertTriangleIcon />
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent className="max-h-(--radix-popover-content-available-height) w-80 max-w-[calc(100vw-2rem)] overflow-auto">
                              <PopoverHeader>
                                <PopoverTitle className="break-all">{id}</PopoverTitle>
                                <PopoverDescription className="break-all font-mono text-xs">
                                  {driver.error}
                                </PopoverDescription>
                              </PopoverHeader>
                            </PopoverContent>
                          </Popover>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-right tabular-nums @max-[46rem]/dashboard:text-left @max-[46rem]/dashboard:whitespace-normal">
                      {stat ? `↓${stat.recv.toLocaleString()} / ↑${stat.sent.toLocaleString()}` : "—"}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      <span className="mr-2 text-xs text-muted-foreground @min-[46rem]/dashboard:hidden">
                        {t("colRestarts")}
                      </span>
                      {driver.restart_count}
                    </TableCell>
                    <TableCell className="col-span-full text-right">
                      <div className="inline-flex gap-2">
                        <Button variant="ghost" size="sm" onClick={() => onOpenDriver(id)}>
                          <PencilIcon data-icon="inline-start" />
                          {t("editConfig")}
                        </Button>
                        <Restart id={id} />
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </div>
  );
}
