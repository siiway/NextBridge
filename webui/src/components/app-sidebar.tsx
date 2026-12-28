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
import { useAppData } from "@/context/app-data-context";
import { useI18n } from "@/context/i18n-context";
import { BrandLogo } from "./brand-logo";
import { handleNavClick, NavigationGroups, toHash, type NavigationProps } from "./navigation";
import { NavUser } from "./nav-user";

export function AppSidebar({ activeNav, onNavigateTarget }: NavigationProps) {
  const { t } = useI18n();
  const { data } = useAppData();
  const { isMobile, state } = useSidebar();
  if (isMobile) return null;

  const version = data.summary?.version;
  const toggleLabel = state === "collapsed" ? t("expandSidebar") : t("collapseSidebar");

  return (
    <Sidebar collapsible="icon" variant="sidebar">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild size="lg" tooltip={t("appName")} className="transition-colors duration-150">
              <a
                href={toHash("overview")}
                onClick={(event) => handleNavClick(event, () => onNavigateTarget("overview"))}
              >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg">
                  <BrandLogo className="size-7!" />
                </span>
                <span className="grid min-w-0 flex-1 text-left text-sm leading-tight transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none group-data-[collapsible=icon]:pointer-events-none group-data-[collapsible=icon]:-translate-x-1.5 group-data-[collapsible=icon]:opacity-0">
                  <span className="truncate font-semibold">{t("appName")}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {version ? `v${version}` : t("consoleSub")}
                  </span>
                </span>
              </a>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent className="group-data-[collapsible=icon]:overflow-y-auto">
        <NavigationGroups activeNav={activeNav} onNavigateTarget={onNavigateTarget} />
      </SidebarContent>

      <SidebarSeparator className="mx-0 transition-opacity duration-200" />
      <SidebarFooter>
        <NavUser onNavigateSettings={() => onNavigateTarget("settings")} />
      </SidebarFooter>
      <SidebarRail aria-label={toggleLabel} title={toggleLabel} />
    </Sidebar>
  );
}
