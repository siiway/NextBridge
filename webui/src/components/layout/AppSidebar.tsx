import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  SidebarSeparator,
  useSidebar,
} from "@/components/ui/sidebar";
import { NavLink } from "react-router-dom";
import { useI18n } from "@/context/i18n-context";
import { BrandLogo } from "@/components/brand-logo";
import type { NavTarget } from "@/lib/types";
import { SidebarUserMenu } from "./SidebarUserMenu";
import { SidebarRepoLink } from "./SidebarRepoLink";
import { NavigationGroups } from "./NavigationGroups";

export function AppSidebar({ activeNav }: { activeNav: NavTarget }) {
  const { t } = useI18n();
  const { isMobile, state } = useSidebar();
  if (isMobile) return null;
  const toggleLabel = state === "collapsed" ? t("expandSidebar") : t("collapseSidebar");

  return (
    <Sidebar collapsible="icon" variant="sidebar">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild className="transition-colors duration-150">
              <NavLink to="/overview">
                <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-card shadow-sm ring-1 ring-border">
                  <BrandLogo />
                </div>
                <span className="truncate text-sm font-semibold transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none group-data-[collapsible=icon]:pointer-events-none group-data-[collapsible=icon]:-translate-x-1.5 group-data-[collapsible=icon]:opacity-0">
                  {t("appName")}
                </span>
              </NavLink>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <NavigationGroups activeNav={activeNav} />
        <SidebarRepoLink className="mt-auto" />
      </SidebarContent>
      <SidebarSeparator className="mx-0" />
      <SidebarFooter>
        <SidebarUserMenu />
      </SidebarFooter>
      <SidebarRail aria-label={toggleLabel} title={toggleLabel} />
    </Sidebar>
  );
}
