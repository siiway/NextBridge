import * as React from "react";
import {
  ArrowLeftRightIcon,
  CpuIcon,
  HistoryIcon,
  LayoutDashboardIcon,
  Link2Icon,
  PuzzleIcon,
  SettingsIcon,
  TerminalIcon,
} from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { useAppData } from "@/context/app-data-context";
import { useI18n } from "@/context/i18n-context";
import type { NavTarget } from "@/lib/types";
import { BrandLogo } from "./brand-logo";
import { NavUser } from "./nav-user";

interface NavItemDef {
  id: NavTarget;
  labelKey: string;
  icon: React.ComponentType;
  badge?: string;
  liveDot?: boolean;
}

interface NavGroupDef {
  labelKey: string;
  items: NavItemDef[];
}

export function AppSidebar({
  activeNav,
  onNavigateTarget,
}: {
  activeNav: NavTarget;
  onNavigateTarget: (target: NavTarget) => void;
}) {
  const { t } = useI18n();
  const { data, streamState } = useAppData();
  const { setOpenMobile } = useSidebar();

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

  const navGroups = React.useMemo<NavGroupDef[]>(
    () => [
      {
        labelKey: "groupWorkspace",
        items: [
          {
            id: "overview",
            labelKey: "navOverview",
            icon: LayoutDashboardIcon,
          },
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
          {
            id: "activity:audit",
            labelKey: "tabAudit",
            icon: HistoryIcon,
          },
          {
            id: "activity:bindings",
            labelKey: "tabBindings",
            icon: Link2Icon,
          },
        ],
      },
      {
        labelKey: "groupSystem",
        items: [
          {
            id: "settings",
            labelKey: "navSettings",
            icon: SettingsIcon,
          },
        ],
      },
    ],
    [
      rulesCount,
      driverHealthy,
      driverTotal,
      pluginEnabled,
      pluginTotal,
      streamState,
    ],
  );

  const handleSelect = React.useCallback(
    (target: NavTarget) => {
      onNavigateTarget(target);
      setOpenMobile(false);
    },
    [onNavigateTarget, setOpenMobile],
  );

  return (
    <Sidebar collapsible="icon" className="nb-vt-sidebar">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="lg"
              tooltip={t("appName")}
              onClick={() => handleSelect("overview")}
            >
              <div className="flex size-8 shrink-0 items-center justify-center rounded-lg">
                <BrandLogo className="size-7" />
              </div>
              <div className="grid min-w-0 flex-1 text-left text-sm leading-tight whitespace-nowrap transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none group-data-[collapsible=icon]:pointer-events-none group-data-[collapsible=icon]:-translate-x-1 group-data-[collapsible=icon]:opacity-0">
                <span className="truncate font-semibold">{t("appName")}</span>
                <span className="truncate font-mono text-xs text-muted-foreground">
                  {version ? `v${version}` : t("consoleSub")}
                </span>
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        {navGroups.map((group) => (
          <SidebarGroup key={group.labelKey}>
            <SidebarGroupLabel>{t(group.labelKey)}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu className="gap-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = activeNav === item.id;
                  const label = t(item.labelKey);
                  return (
                    <SidebarMenuItem key={item.id}>
                      <SidebarMenuButton
                        isActive={active}
                        aria-current={active ? "page" : undefined}
                        tooltip={
                          item.badge ? `${label} (${item.badge})` : label
                        }
                        onClick={() => handleSelect(item.id)}
                      >
                        <Icon />
                        <span>{label}</span>
                      </SidebarMenuButton>
                      {item.badge && (
                        <SidebarMenuBadge className="font-mono text-[11px] text-muted-foreground">
                          {item.badge}
                        </SidebarMenuBadge>
                      )}
                      {item.liveDot && (
                        <SidebarMenuBadge>
                          <span
                            className="size-2 rounded-full bg-status-healthy"
                            aria-hidden="true"
                          />
                        </SidebarMenuBadge>
                      )}
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>

      <SidebarFooter>
        <NavUser onNavigateSettings={() => handleSelect("settings")} />
      </SidebarFooter>

      <SidebarRail />
    </Sidebar>
  );
}
