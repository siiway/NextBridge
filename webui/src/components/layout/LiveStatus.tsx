import { useState } from "react";
import { RefreshCwIcon, TerminalIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { Separator } from "@/components/ui/separator";
import { useI18n } from "@/context/i18n-context";
import { useAppData } from "@/context/app-data-context";
import type { NavigateTarget } from "@/lib/navigation";
import { formatUptime } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export function LiveStatus({ go }: { go: NavigateTarget }) {
  const { lang, t } = useI18n();
  const { data, streamState, reloading, reloadAll } = useAppData();
  const [statusOpen, setStatusOpen] = useState(false);
  const driverTotal = Object.keys(data.drivers).length;
  const driverHealthy =
    data.summary?.counts.drivers_healthy ??
    Object.values(data.drivers).filter((d) => d.health === "healthy").length;
  const rulesCount = data.summary?.counts.rules ?? data.rules.length;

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
  return (
    <Popover open={statusOpen} onOpenChange={setStatusOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" aria-label={`${t("statusPopoverTitle")}: ${liveLabel}`}>
          <span className={cn("size-2 rounded-full app-status-pulse", statusDotClass)} />
          <span className="hidden lg:inline">{liveLabel}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72">
        <PopoverHeader>
          <PopoverTitle className="flex items-center gap-2 text-sm">
            <span className={cn("size-2 rounded-full", statusDotClass)} />
            <span>{t("statusPopoverTitle")}</span>
          </PopoverTitle>
          <PopoverDescription className="text-xs">
            {t("liveTooltip")} · {liveLabel}
          </PopoverDescription>
        </PopoverHeader>

        <div className="flex flex-col gap-2.5 rounded-md border bg-muted/40 p-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-0.5">
              <span className="text-muted-foreground">{t("statDrivers")}</span>
              <span className="font-mono font-semibold tabular-nums">
                {driverHealthy} / {driverTotal}
              </span>
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="text-muted-foreground">{t("statRules")}</span>
              <span className="font-mono font-semibold tabular-nums">{rulesCount}</span>
            </div>
          </div>
          <Separator />
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">{t("statUptime")}</span>
            <span className="font-mono font-medium tabular-nums">
              {formatUptime(lang, data.summary?.uptime_seconds ?? 0)}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="flex-1"
            onClick={() => {
              setStatusOpen(false);
              go("activity:logs");
            }}
          >
            <TerminalIcon data-icon="inline-start" />
            {t("viewLiveLogs")}
          </Button>
          <Button
            size="sm"
            className="flex-1"
            disabled={reloading}
            onClick={() => {
              setStatusOpen(false);
              void reloadAll();
            }}
          >
            {reloading ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <RefreshCwIcon data-icon="inline-start" />
            )}
            {t("triggerReload")}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
