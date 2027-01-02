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

import { NavLink } from "react-router-dom";
import { NAV_GROUPS, pathFor } from "@/lib/navigation";

export function NavigationGroups({ activeNav }: { activeNav: NavTarget }) {
  const { t } = useI18n();
  const { data, streamState } = useAppData();
  const { isMobile, setOpenMobile } = useSidebar();
  const counts = data.summary?.counts;
  const healthy =
    counts?.drivers_healthy ?? Object.values(data.drivers).filter((d) => d.health === "healthy").length;
  const enabled =
    counts?.plugins_enabled ?? Object.values(data.plugins).filter((p) => p.state === "ENABLED").length;
  const badges: Partial<Record<NavTarget, string>> = {
    rules: String(counts?.rules ?? data.rules.length),
    "runtime:drivers": `${healthy}/${Object.keys(data.drivers).length}`,
    "runtime:plugins": `${enabled}/${Object.keys(data.plugins).length}`,
  };

  return (
    <nav aria-label={t(isMobile ? "dockMenu" : "navLabel")}>
      {NAV_GROUPS.map((group) => (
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
                      <NavLink
                        to={pathFor(id)}
                        aria-current={active ? "page" : undefined}
                        aria-label={title}
                        onClick={() => setOpenMobile(false)}
                      >
                        <Icon aria-hidden="true" />
                        <span className="transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none group-data-[collapsible=icon]:-translate-x-1.5 group-data-[collapsible=icon]:opacity-0">
                          {label}
                        </span>
                      </NavLink>
                    </SidebarMenuButton>
                    {detail && (
                      <SidebarMenuBadge
                        aria-hidden="true"
                        className="text-muted-foreground tabular-nums"
                      >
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
