import * as React from "react";
import {
  ArrowLeftRightIcon,
  BookOpenIcon,
  CheckIcon,
  ChevronDownIcon,
  CpuIcon,
  ExternalLinkIcon,
  FlaskConicalIcon,
  HistoryIcon,
  LanguagesIcon,
  LayoutDashboardIcon,
  Link2Icon,
  LogOutIcon,
  MenuIcon,
  MonitorIcon,
  MoonIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  PuzzleIcon,
  RefreshCwIcon,
  SearchIcon,
  SettingsIcon,
  SunIcon,
  TerminalIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useAppData } from "@/context/app-data-context";
import { useI18n } from "@/context/i18n-context";
import { useTheme } from "@/context/theme-context";
import { docUrl } from "@/lib/docs-catalog";
import { formatUptime } from "@/lib/i18n";
import type { NavTarget, ThemeMode } from "@/lib/types";
import { cn } from "@/lib/utils";
import { BrandLogo } from "./brand-logo";

const SIDEBAR_STORAGE_KEY = "nb-sidebar-collapsed";

interface NavItemDef {
  id: NavTarget;
  labelKey: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
  liveDot?: boolean;
}

interface NavGroupDef {
  labelKey: string;
  items: NavItemDef[];
}

function readInitialCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function AppShell({
  activeNav,
  onNavigateTarget,
  onOpenCommand,
  onOpenSimulator,
  children,
}: {
  activeNav: NavTarget;
  onNavigateTarget: (target: NavTarget) => void;
  onOpenCommand: () => void;
  onOpenSimulator: () => void;
  children: React.ReactNode;
}) {
  const { lang, setLang, t } = useI18n();
  const { mode, resolvedScheme, setMode } = useTheme();
  const { user, streamState, reloading, data, reloadAll, logout } = useAppData();

  const [collapsed, setCollapsed] = React.useState(readInitialCollapsed);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [statusOpen, setStatusOpen] = React.useState(false);

  const toggleCollapsed = React.useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggleCollapsed();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleCollapsed]);

  const version = data.summary?.version;
  const driverTotal = Object.keys(data.drivers).length;
  const driverHealthy =
    data.summary?.counts.drivers_healthy ??
    Object.values(data.drivers).filter((d) => d.health === "healthy").length;
  const pluginTotal = Object.keys(data.plugins).length;
  const pluginEnabled =
    data.summary?.counts.plugins_enabled ??
    Object.values(data.plugins).filter((p) => p.state === "ENABLED").length;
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

  const navGroups = React.useMemo<NavGroupDef[]>(
    () => [
      {
        labelKey: "groupWorkspace",
        items: [
          { id: "overview", labelKey: "navOverview", icon: LayoutDashboardIcon },
          {
            id: "rules",
            labelKey: "navRules",
            icon: ArrowLeftRightIcon,
            badge: String(rulesCount),
          },
        ],
      },
      {
        labelKey: "groupRuntime",
        items: [
          {
            id: "runtime:drivers",
            labelKey: "tabDrivers",
            icon: CpuIcon,
            badge: `${driverHealthy}/${driverTotal}`,
          },
          {
            id: "runtime:plugins",
            labelKey: "tabPlugins",
            icon: PuzzleIcon,
            badge: `${pluginEnabled}/${pluginTotal}`,
          },
        ],
      },
      {
        labelKey: "groupTelemetry",
        items: [
          {
            id: "activity:logs",
            labelKey: "tabLogs",
            icon: TerminalIcon,
            liveDot: streamState === "connected",
          },
          { id: "activity:audit", labelKey: "tabAudit", icon: HistoryIcon },
          { id: "activity:bindings", labelKey: "tabBindings", icon: Link2Icon },
        ],
      },
      {
        labelKey: "groupSystem",
        items: [{ id: "settings", labelKey: "navSettings", icon: SettingsIcon }],
      },
    ],
    [rulesCount, driverHealthy, driverTotal, pluginEnabled, pluginTotal, streamState],
  );

  const handleSelectNav = React.useCallback(
    (target: NavTarget) => {
      onNavigateTarget(target);
      setMobileOpen(false);
    },
    [onNavigateTarget],
  );

  const renderNavContent = (isCollapsed: boolean, isMobileDrawer = false) => (
    <nav
      aria-label={t("navLabel")}
      className="nb-scroll-stable flex flex-1 flex-col gap-4 overflow-y-auto px-2.5 py-4"
    >
      {navGroups.map((group, gIdx) => (
        <div key={group.labelKey} className="flex flex-col gap-1">
          {isCollapsed && !isMobileDrawer ? (
            gIdx > 0 ? (
              <Separator className="mx-auto my-1 w-6" />
            ) : null
          ) : (
            <div className="px-2.5 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground">
              {t(group.labelKey)}
            </div>
          )}

          {group.items.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            const label = t(item.labelKey);

            const buttonEl = (
              <button
                key={item.id}
                type="button"
                aria-current={active ? "page" : undefined}
                aria-label={isCollapsed && !isMobileDrawer ? label : undefined}
                title={isCollapsed && !isMobileDrawer ? label : undefined}
                onClick={() => handleSelectNav(item.id)}
                className={cn(
                  "group relative flex items-center rounded-md text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isCollapsed && !isMobileDrawer
                    ? "mx-auto size-9 justify-center"
                    : "h-9 w-full gap-2.5 px-2.5 text-left",
                  active
                    ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground before:absolute before:top-1.5 before:bottom-1.5 before:left-0 before:w-[3px] before:rounded-r-full before:bg-primary"
                    : "text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
                )}
              >
                <Icon className="size-4 shrink-0" />
                {(!isCollapsed || isMobileDrawer) && (
                  <>
                    <span className="truncate">{label}</span>
                    {item.liveDot && (
                      <span
                        className="ml-auto size-1.5 shrink-0 rounded-full bg-status-healthy"
                        aria-hidden="true"
                      />
                    )}
                    {item.badge && (
                      <span
                        className={cn(
                          "ml-auto rounded-md px-1.5 py-0.5 font-mono text-[10px] leading-none tabular-nums",
                          active
                            ? "bg-background/80 text-foreground"
                            : "bg-muted text-muted-foreground",
                        )}
                      >
                        {item.badge}
                      </span>
                    )}
                  </>
                )}
              </button>
            );

            if (isCollapsed && !isMobileDrawer) {
              return (
                <Tooltip key={item.id}>
                  <TooltipTrigger render={buttonEl} />
                  <TooltipContent side="right" className="flex items-center gap-2">
                    <span>{label}</span>
                    {item.badge && (
                      <span className="font-mono text-[10px] opacity-75">
                        {item.badge}
                      </span>
                    )}
                  </TooltipContent>
                </Tooltip>
              );
            }

            return buttonEl;
          })}
        </div>
      ))}
    </nav>
  );

  const themeOptions: Array<{
    value: ThemeMode;
    labelKey: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { value: "system", labelKey: "themeSystem", icon: MonitorIcon },
    { value: "light", labelKey: "themeLight", icon: SunIcon },
    { value: "dark", labelKey: "themeDark", icon: MoonIcon },
  ];

  return (
    <div className="flex min-h-svh w-full flex-col bg-background">
      {/* Full-width sticky top header bar (New-API HeaderBar layout) */}
      <header className="sticky top-0 z-30 flex h-14 w-full shrink-0 items-center justify-between gap-3 border-b bg-background/85 px-3 backdrop-blur-md md:pl-0 md:pr-4">
        <div className="flex h-full min-w-0 items-center">
          <div
            className={cn(
              "flex h-full shrink-0 items-center transition-[width] duration-200 ease-in-out md:border-r",
              collapsed ? "md:w-[60px] md:justify-center md:px-0" : "md:w-56 md:px-3",
            )}
          >
            <Button
              variant="ghost"
              size="icon-sm"
              className="mr-1 md:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label={t("expandSidebar")}
            >
              <MenuIcon />
            </Button>

            <button
              type="button"
              onClick={() => handleSelectNav("overview")}
              aria-label={t("appName")}
              title={collapsed ? t("appName") : undefined}
              className={cn(
                "flex min-w-0 items-center gap-2 rounded-md px-1.5 py-1 transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
                collapsed ? "md:justify-center md:px-1" : "shrink-0",
              )}
            >
              <BrandLogo className="size-7" />
              <span
                className={cn(
                  "truncate text-sm font-semibold tracking-tight",
                  collapsed && "md:hidden",
                )}
              >
                {t("appName")}
              </span>
              {version && (
                <Badge
                  variant="secondary"
                  className={cn(
                    "hidden px-1.5 py-0 font-mono text-[10px] sm:inline-flex",
                    collapsed && "md:hidden",
                  )}
                >
                  v{version}
                </Badge>
              )}
            </button>
          </div>

          <nav
            aria-label={t("topNavLabel")}
            className="hidden items-center gap-1 md:pl-3 lg:flex"
          >
            <Button
              variant={activeNav === "overview" ? "secondary" : "ghost"}
              size="sm"
              onClick={() => handleSelectNav("overview")}
            >
              {t("navOverview")}
            </Button>
            <Button variant="ghost" size="sm" onClick={onOpenSimulator}>
              <FlaskConicalIcon data-icon="inline-start" />
              {t("topSimulator")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              nativeButton={false}
              render={
                <a
                  href={docUrl(lang, "getting-started")}
                  target="_blank"
                  rel="noopener noreferrer"
                />
              }
            >
              <BookOpenIcon data-icon="inline-start" />
              {t("officialDocs")}
              <ExternalLinkIcon data-icon="inline-end" className="opacity-60" />
            </Button>
          </nav>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            variant="outline"
            size="sm"
            className="hidden text-muted-foreground md:inline-flex md:w-44 md:justify-start lg:w-52"
            onClick={onOpenCommand}
          >
            <SearchIcon data-icon="inline-start" />
            <span className="truncate">{t("commandTrigger")}</span>
            <kbd className="ml-auto rounded border bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
              ⌘K
            </kbd>
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="md:hidden"
            onClick={onOpenCommand}
            aria-label={t("commandTitle")}
          >
            <SearchIcon />
          </Button>

          {/* Live Status Popover */}
          <Popover open={statusOpen} onOpenChange={setStatusOpen}>
            <PopoverTrigger
              render={
                <Button
                  variant="outline"
                  size="sm"
                  className="hidden gap-1.5 px-2.5 sm:inline-flex"
                  aria-label={t("statusPopoverTitle")}
                />
              }
            >
              <span className={cn("size-1.5 rounded-full", statusDotClass)} />
              <span className="text-xs">{liveLabel}</span>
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

              <div className="mt-3 grid grid-cols-2 gap-2 rounded-md border bg-muted/40 p-2.5 text-xs">
                <div className="flex flex-col gap-0.5">
                  <span className="text-muted-foreground">{t("statDrivers")}</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {driverHealthy} / {driverTotal}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="text-muted-foreground">{t("statRules")}</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {rulesCount}
                  </span>
                </div>
                <div className="col-span-2 flex items-center justify-between border-t pt-2">
                  <span className="text-muted-foreground">{t("statUptime")}</span>
                  <span className="font-mono font-medium tabular-nums">
                    {formatUptime(lang, data.summary?.uptime_seconds ?? 0)}
                  </span>
                </div>
              </div>

              <div className="mt-3 flex items-center gap-2">
                <Button
                  variant="outline"
                  size="xs"
                  className="flex-1"
                  onClick={() => {
                    setStatusOpen(false);
                    handleSelectNav("activity:logs");
                  }}
                >
                  <TerminalIcon data-icon="inline-start" />
                  {t("viewLiveLogs")}
                </Button>
                <Button
                  size="xs"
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

          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  disabled={reloading}
                  aria-label={reloading ? t("reloading") : t("reloadAll")}
                  onClick={() => void reloadAll()}
                />
              }
            >
              {reloading ? <Spinner /> : <RefreshCwIcon />}
            </TooltipTrigger>
            <TooltipContent>{reloading ? t("reloading") : t("reloadAll")}</TooltipContent>
          </Tooltip>

          {/* Language Dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("langLabel")}
                />
              }
            >
              <LanguagesIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
              <DropdownMenuGroup>
                <DropdownMenuLabel className="text-xs text-muted-foreground">
                  {t("langLabel")}
                </DropdownMenuLabel>
                <DropdownMenuItem onClick={() => setLang("zh")}>
                  <span>简体中文</span>
                  {lang === "zh" && <CheckIcon className="ml-auto" />}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setLang("en")}>
                  <span>English</span>
                  {lang === "en" && <CheckIcon className="ml-auto" />}
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Theme Dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("switchTheme")}
                />
              }
            >
              {resolvedScheme === "dark" ? <MoonIcon /> : <SunIcon />}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuGroup>
                <DropdownMenuLabel className="text-xs text-muted-foreground">
                  {t("themeLabel")}
                </DropdownMenuLabel>
                {themeOptions.map((opt) => {
                  const Icon = opt.icon;
                  return (
                    <DropdownMenuItem
                      key={opt.value}
                      onClick={() => setMode(opt.value)}
                    >
                      <Icon />
                      <span>{t(opt.labelKey)}</span>
                      {mode === opt.value && <CheckIcon className="ml-auto" />}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>

          <Separator orientation="vertical" className="mx-0.5 hidden h-5 sm:block" />

          {/* Top-right User Profile Dropdown (New-API signature) */}
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="sm"
                  className="gap-2 pr-2 pl-1.5"
                />
              }
            >
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary font-mono text-[11px] font-medium text-primary-foreground uppercase">
                {(user || "A").slice(0, 1)}
              </span>
              <span className="hidden max-w-24 truncate text-sm font-medium sm:inline">
                {user || t("account")}
              </span>
              <ChevronDownIcon className="hidden text-muted-foreground sm:block" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuGroup>
                <DropdownMenuLabel className="font-normal">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-sm font-medium">{user || t("account")}</span>
                    <span className="text-xs text-muted-foreground">
                      {t("account")} · {t("appName")}
                      {version ? ` v${version}` : ""}
                    </span>
                  </div>
                </DropdownMenuLabel>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuItem onClick={() => handleSelectNav("settings")}>
                  <SettingsIcon />
                  <span>{t("navSettings")}</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  render={
                    <a
                      href={docUrl(lang, "getting-started")}
                      target="_blank"
                      rel="noopener noreferrer"
                    />
                  }
                >
                  <BookOpenIcon />
                  <span>{t("officialDocs")}</span>
                  <ExternalLinkIcon className="ml-auto opacity-60" />
                </DropdownMenuItem>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuItem
                  variant="destructive"
                  onClick={() => void logout()}
                >
                  <LogOutIcon />
                  <span>{t("logout")}</span>
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      {/* Body: Left collapsible sidebar + Main content */}
      <div className="flex min-h-[calc(100svh-3.5rem)] w-full flex-1">
        {/* Desktop Sidebar */}
        <aside
          data-collapsed={collapsed ? "true" : "false"}
          className={cn(
            "sticky top-14 hidden h-[calc(100svh-3.5rem)] shrink-0 flex-col border-r bg-sidebar text-sidebar-foreground transition-[width] duration-200 ease-in-out md:flex",
            collapsed ? "w-[60px]" : "w-56",
          )}
        >
          {renderNavContent(collapsed, false)}

          <div className="border-t p-2">
            {collapsed ? (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="mx-auto flex"
                      onClick={toggleCollapsed}
                      aria-label={t("expandSidebar")}
                    />
                  }
                >
                  <PanelLeftOpenIcon />
                </TooltipTrigger>
                <TooltipContent side="right">{t("expandSidebar")}</TooltipContent>
              </Tooltip>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                className="w-full justify-start text-muted-foreground hover:text-foreground"
                onClick={toggleCollapsed}
              >
                <PanelLeftCloseIcon data-icon="inline-start" />
                <span className="truncate">{t("collapseSidebar")}</span>
                <kbd className="ml-auto rounded border bg-muted px-1 py-0.5 font-mono text-[10px]">
                  ⌘B
                </kbd>
              </Button>
            )}
          </div>
        </aside>

        {/* Mobile Drawer Navigation */}
        <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
          <SheetContent
            side="left"
            className="flex w-64 flex-col gap-0 bg-sidebar p-0 text-sidebar-foreground"
          >
            <SheetHeader className="border-b px-4 py-3.5">
              <SheetTitle className="flex items-center gap-2 text-sm">
                <BrandLogo className="size-6" />
                <span>{t("appName")}</span>
                {version && (
                  <Badge variant="secondary" className="px-1.5 py-0 font-mono text-[10px]">
                    v{version}
                  </Badge>
                )}
              </SheetTitle>
              <SheetDescription className="sr-only">
                {t("navLabel")}
              </SheetDescription>
            </SheetHeader>
            {renderNavContent(false, true)}
            <div className="flex flex-col gap-1 border-t p-3">
              <Button
                variant="outline"
                size="sm"
                className="justify-start"
                onClick={() => {
                  setMobileOpen(false);
                  onOpenSimulator();
                }}
              >
                <FlaskConicalIcon data-icon="inline-start" />
                {t("topSimulator")}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="justify-start"
                nativeButton={false}
                render={
                  <a
                    href={docUrl(lang, "getting-started")}
                    target="_blank"
                    rel="noopener noreferrer"
                  />
                }
              >
                <BookOpenIcon data-icon="inline-start" />
                {t("officialDocs")}
                <ExternalLinkIcon className="ml-auto opacity-60" />
              </Button>
            </div>
          </SheetContent>
        </Sheet>

        {/* Single primary content landmark */}
        <main className="min-w-0 flex-1">
          <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 p-4 md:p-6">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
