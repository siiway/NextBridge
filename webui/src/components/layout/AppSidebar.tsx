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
import { toast } from "sonner";
import { useI18n } from "@/context/i18n-context";
import { BrandLogo } from "@/components/brand-logo";
import type { NavTarget } from "@/lib/types";
import { useAppData } from "@/context/app-data-context";
import { SidebarUserMenu } from "./SidebarUserMenu";
import { SidebarDocsLink, SidebarRepoLink } from "./SidebarRepoLink";
import { NavigationGroups } from "./NavigationGroups";

export function AppSidebar({ activeNav }: { activeNav: NavTarget }) {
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
            <SidebarMenuButton size="lg" asChild className="transition-colors duration-150">
              <NavLink to="/overview">
                <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-card shadow-sm ring-1 ring-border">
                  <BrandLogo />
                </div>
                <span className="grid min-w-0 flex-1 text-left leading-tight transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none group-data-[collapsible=icon]:pointer-events-none group-data-[collapsible=icon]:-translate-x-1.5 group-data-[collapsible=icon]:opacity-0">
                  <span className="truncate text-sm font-semibold">{t("appName")}</span>
                  {version && (
                    <span
                      role="button"
                      tabIndex={0}
                      title={t("copyVersion")}
                      aria-label={`${t("copyVersion")}: v${version}`}
                      className="w-fit truncate rounded-sm text-xs font-normal text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        void navigator.clipboard
                          .writeText(version)
                          .then(() => toast.success(t("versionCopied", { version })))
                          .catch(() => toast.error(t("actionFailed")));
                      }}
                      onKeyDown={(event) => {
                        if (event.key !== "Enter" && event.key !== " ") return;
                        event.preventDefault();
                        event.stopPropagation();
                        void navigator.clipboard
                          .writeText(version)
                          .then(() => toast.success(t("versionCopied", { version })))
                          .catch(() => toast.error(t("actionFailed")));
                      }}
                    >
                      v{version}
                    </span>
                  )}
                </span>
              </NavLink>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <NavigationGroups activeNav={activeNav} />
        <SidebarDocsLink className="mt-auto" />
        <SidebarRepoLink />
      </SidebarContent>
      <SidebarSeparator className="mx-0" />
      <SidebarFooter>
        <SidebarUserMenu />
      </SidebarFooter>
      <SidebarRail aria-label={toggleLabel} title={toggleLabel} />
    </Sidebar>
  );
}
