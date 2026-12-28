import * as React from "react";
import {
  FlaskConicalIcon,
  RefreshCwIcon,
  SearchIcon,
  TerminalIcon,
} from "lucide-react";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { Spinner } from "@/components/ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useAppData } from "@/context/app-data-context";
import { useI18n } from "@/context/i18n-context";
import { formatUptime } from "@/lib/i18n";
import type { NavTarget } from "@/lib/types";
import { cn } from "@/lib/utils";
import { MobileBottomNav } from "./layout/MobileBottomNav";
import { ThemeToggle } from "./theme-toggle";
import { AppSidebar } from "./app-sidebar";

const SIDEBAR_STORAGE_KEY = "nb-sidebar-collapsed";

function readInitialOpen(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_STORAGE_KEY) !== "1";
  } catch {
    return true;
  }
}

function getBreadcrumbMeta(activeNav: NavTarget): {
  groupKey: string;
  pageKey: string;
  groupTarget: NavTarget;
} {
  switch (activeNav) {
    case "overview":
      return {
        groupKey: "groupWorkspace",
        pageKey: "navOverview",
        groupTarget: "overview",
      };
    case "rules":
      return {
        groupKey: "groupWorkspace",
        pageKey: "navRules",
        groupTarget: "overview",
      };
    case "runtime:drivers":
      return {
        groupKey: "groupRuntime",
        pageKey: "tabDrivers",
        groupTarget: "runtime:drivers",
      };
    case "runtime:plugins":
      return {
        groupKey: "groupRuntime",
        pageKey: "tabPlugins",
        groupTarget: "runtime:drivers",
      };
    case "activity:logs":
      return {
        groupKey: "groupTelemetry",
        pageKey: "tabLogs",
        groupTarget: "activity:logs",
      };
    case "activity:audit":
      return {
        groupKey: "groupTelemetry",
        pageKey: "tabAudit",
        groupTarget: "activity:logs",
      };
    case "activity:bindings":
      return {
        groupKey: "groupTelemetry",
        pageKey: "tabBindings",
        groupTarget: "activity:logs",
      };
    case "settings":
      return {
        groupKey: "groupSystem",
        pageKey: "navSettings",
        groupTarget: "settings",
      };
  }
}

export function AppShell({
  activeNav,
  onNavigateTarget,
  onOpenCommand,
  onOpenSimulator,
  pageRef,
  pageTransitionKey,
  children,
}: {
  activeNav: NavTarget;
  onNavigateTarget: (target: NavTarget) => void;
  onOpenCommand: () => void;
  onOpenSimulator: () => void;
  pageRef?: React.RefObject<HTMLDivElement | null>;
  pageTransitionKey?: string;
  children: React.ReactNode;
}) {
  const { lang, t } = useI18n();
  const { streamState, reloading, data, reloadAll } = useAppData();

  const [open, setOpen] = React.useState(readInitialOpen);
  const [statusOpen, setStatusOpen] = React.useState(false);

  const handleOpenChange = React.useCallback((next: boolean) => {
    setOpen(next);
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "0" : "1");
    } catch {
      // ignore
    }
  }, []);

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

  const crumb = getBreadcrumbMeta(activeNav);
  const toggleLabel = open ? t("collapseSidebar") : t("expandSidebar");

  return (
    <SidebarProvider open={open} onOpenChange={handleOpenChange}>
      <AppSidebar activeNav={activeNav} onNavigateTarget={onNavigateTarget} />

      <SidebarInset className="min-w-0">
        <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b bg-background/85 px-4 backdrop-blur-md">
          <div className="flex min-w-0 items-center gap-2">
            <Tooltip>
              <TooltipTrigger asChild>
                <SidebarTrigger className="-ml-1 hidden md:inline-flex" aria-label={toggleLabel} />
              </TooltipTrigger>
              <TooltipContent className="flex items-center gap-2">
                <span>{toggleLabel}</span>
                <Kbd>⌘B</Kbd>
              </TooltipContent>
            </Tooltip>

            <Separator
              orientation="vertical"
              className="mr-1 hidden md:block data-[orientation=vertical]:h-4"
            />

            <Breadcrumb className="min-w-0">
              <BreadcrumbList className="flex-nowrap">
                <BreadcrumbItem className="hidden sm:inline-flex">
                  {crumb.groupTarget === activeNav ? (
                    <span className="truncate">{t(crumb.groupKey)}</span>
                  ) : (
                    <BreadcrumbLink asChild>
                      <button type="button" onClick={() => onNavigateTarget(crumb.groupTarget)}>
                        {t(crumb.groupKey)}
                      </button>
                    </BreadcrumbLink>
                  )}
                </BreadcrumbItem>
                <BreadcrumbSeparator className="hidden sm:inline-flex" />
                <BreadcrumbItem className="min-w-0">
                  <BreadcrumbPage className="truncate">
                    {t(crumb.pageKey)}
                  </BreadcrumbPage>
                </BreadcrumbItem>
              </BreadcrumbList>
            </Breadcrumb>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Button
              variant="outline"
              className="hidden lg:inline-flex"
              onClick={onOpenSimulator}
            >
              <FlaskConicalIcon data-icon="inline-start" />
              {t("topSimulator")}
            </Button>

            <Button
              variant="outline"
              className="hidden text-muted-foreground md:inline-flex md:w-48 md:justify-start lg:w-56"
              onClick={onOpenCommand}
            >
              <SearchIcon data-icon="inline-start" />
              <span className="truncate">{t("commandTrigger")}</span>
              <Kbd className="ml-auto">⌘K</Kbd>
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden"
              onClick={onOpenCommand}
              aria-label={t("commandTitle")}
            >
              <SearchIcon />
            </Button>

            <Popover open={statusOpen} onOpenChange={setStatusOpen}>
              <PopoverTrigger asChild>
                <Button variant="outline" aria-label={`${t("statusPopoverTitle")}: ${liveLabel}`}>
                  <span className={cn("size-2 rounded-full", statusDotClass)} />
                  <span className="hidden sm:inline">{liveLabel}</span>
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-72">
                <PopoverHeader>
                  <PopoverTitle className="flex items-center gap-2 text-sm">
                    <span
                      className={cn("size-2 rounded-full", statusDotClass)}
                    />
                    <span>{t("statusPopoverTitle")}</span>
                  </PopoverTitle>
                  <PopoverDescription className="text-xs">
                    {t("liveTooltip")} · {liveLabel}
                  </PopoverDescription>
                </PopoverHeader>

                <div className="flex flex-col gap-2.5 rounded-md border bg-muted/40 p-3 text-xs">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-muted-foreground">
                        {t("statDrivers")}
                      </span>
                      <span className="font-mono font-semibold tabular-nums">
                        {driverHealthy} / {driverTotal}
                      </span>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <span className="text-muted-foreground">
                        {t("statRules")}
                      </span>
                      <span className="font-mono font-semibold tabular-nums">
                        {rulesCount}
                      </span>
                    </div>
                  </div>
                  <Separator />
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">
                      {t("statUptime")}
                    </span>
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
                      onNavigateTarget("activity:logs");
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
            <ThemeToggle />

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={reloading}
                  aria-label={reloading ? t("reloading") : t("reloadAll")}
                  onClick={() => void reloadAll()}
                >
                  {reloading ? <Spinner /> : <RefreshCwIcon />}
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                {reloading ? t("reloading") : t("reloadAll")}
              </TooltipContent>
            </Tooltip>
          </div>
        </header>

        <div
          ref={pageRef}
          tabIndex={-1}
          className="mx-auto flex w-full max-w-7xl min-w-0 flex-1 flex-col gap-6 p-4 pb-[calc(6.25rem+env(safe-area-inset-bottom))] outline-none md:p-6"
        >
          <React.Suspense fallback={<Spinner className="mx-auto mt-10" aria-label={t("loading")} />}>
            <div key={pageTransitionKey} className="app-page-enter flex min-w-0 flex-col gap-6">
              {children}
            </div>
          </React.Suspense>
        </div>
      </SidebarInset>
      <MobileBottomNav activeNav={activeNav} onNavigateTarget={onNavigateTarget} />
    </SidebarProvider>
  );
}
