import type { MouseEvent } from "react";
import {
  ArrowLeftRightIcon,
  CpuIcon,
  HistoryIcon,
  LayoutDashboardIcon,
  Link2Icon,
  PuzzleIcon,
  SettingsIcon,
  TerminalIcon,
  type LucideIcon,
} from "lucide-react";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { useAppData } from "@/context/app-data-context";
import { useI18n } from "@/context/i18n-context";
import type { NavTarget } from "@/lib/types";

export interface NavigationProps {
  activeNav: NavTarget;
  onNavigateTarget: (target: NavTarget) => void;
}

interface NavItem {
  id: NavTarget;
  labelKey: string;
  icon: LucideIcon;
  mobilePin?: boolean;
}

const groups: { labelKey: string; items: NavItem[] }[] = [
  {
    labelKey: "groupWorkspace",
    items: [
      { id: "overview", labelKey: "navOverview", icon: LayoutDashboardIcon, mobilePin: true },
      { id: "rules", labelKey: "navRules", icon: ArrowLeftRightIcon, mobilePin: true },
    ],
  },
  {
    labelKey: "groupRuntime",
    items: [
      { id: "runtime:drivers", labelKey: "tabDrivers", icon: CpuIcon, mobilePin: true },
      { id: "runtime:plugins", labelKey: "tabPlugins", icon: PuzzleIcon },
    ],
  },
  {
    labelKey: "groupTelemetry",
    items: [
      { id: "activity:logs", labelKey: "tabLogs", icon: TerminalIcon, mobilePin: true },
      { id: "activity:audit", labelKey: "tabAudit", icon: HistoryIcon },
      { id: "activity:bindings", labelKey: "tabBindings", icon: Link2Icon },
    ],
  },
  {
    labelKey: "groupSystem",
    items: [{ id: "settings", labelKey: "navSettings", icon: SettingsIcon }],
  },
];

export const pinnedItems = groups.flatMap((group) => group.items).filter((item) => item.mobilePin);

export function toHash(target: NavTarget): string {
  return `#/${target.replace(":", "/")}`;
}

// Keep native copy-link, middle-click and open-in-new-tab behavior.
export function handleNavClick(event: MouseEvent<HTMLAnchorElement>, navigate: () => void) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return;
  }
  event.preventDefault();
  navigate();
}

export function NavigationGroups({ activeNav, onNavigateTarget }: NavigationProps) {
  const { t } = useI18n();
  const { data, streamState } = useAppData();
  const { isMobile } = useSidebar();
  const counts = data.summary?.counts;
  const healthy = counts?.drivers_healthy ??
    Object.values(data.drivers).filter((d) => d.health === "healthy").length;
  const enabled = counts?.plugins_enabled ??
    Object.values(data.plugins).filter((p) => p.state === "ENABLED").length;
  const badges: Partial<Record<NavTarget, string>> = {
    rules: String(counts?.rules ?? data.rules.length),
    "runtime:drivers": `${healthy}/${Object.keys(data.drivers).length}`,
    "runtime:plugins": `${enabled}/${Object.keys(data.plugins).length}`,
  };

  return (
    <nav aria-label={t(isMobile ? "dockMenu" : "navLabel")}>
      {groups.map((group) => (
        <SidebarGroup key={group.labelKey}>
          <SidebarGroupLabel>{t(group.labelKey)}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {group.items.map(({ id, labelKey, icon: Icon }) => {
                const active = activeNav === id;
                const label = t(labelKey);
                const badge = badges[id];
                const live = id === "activity:logs" && streamState === "connected";
                const detail = live ? t("liveConnected") : badge;
                const title = detail ? `${label} (${detail})` : label;
                return (
                  <SidebarMenuItem key={id}>
                    <SidebarMenuButton
                      asChild
                      isActive={active}
                      tooltip={isMobile ? undefined : title}
                      size={isMobile ? "lg" : "default"}
                      className="transition-colors duration-150"
                    >
                      <a
                        href={toHash(id)}
                        aria-current={active ? "page" : undefined}
                        aria-label={title}
                        onClick={(event) => handleNavClick(event, () => onNavigateTarget(id))}
                      >
                        <Icon aria-hidden="true" />
                        <span className="transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none group-data-[collapsible=icon]:-translate-x-1.5 group-data-[collapsible=icon]:opacity-0">
                          {label}
                        </span>
                      </a>
                    </SidebarMenuButton>
                    {detail && (
                      <SidebarMenuBadge aria-hidden="true" className="text-muted-foreground tabular-nums">
                        {live ? <span className="size-2 rounded-full bg-status-healthy" /> : badge}
                      </SidebarMenuBadge>
                    )}
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      ))}
    </nav>
  );
}
