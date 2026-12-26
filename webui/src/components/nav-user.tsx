import {
  BookOpenIcon,
  ChevronsUpDownIcon,
  ExternalLinkIcon,
  LanguagesIcon,
  LogOutIcon,
  MonitorIcon,
  MoonIcon,
  SettingsIcon,
  SunIcon,
} from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { useAppData } from "@/context/app-data-context";
import { useI18n } from "@/context/i18n-context";
import { useTheme } from "@/context/theme-context";
import { docUrl } from "@/lib/docs-catalog";
import type { Lang, ThemeMode } from "@/lib/types";
import { cn } from "@/lib/utils";

export function NavUser({
  onNavigateSettings,
}: {
  onNavigateSettings: () => void;
}) {
  const { lang, setLang, t } = useI18n();
  const { mode, resolvedScheme, setMode } = useTheme();
  const { user, data, logout } = useAppData();
  const { isMobile, state, setOpenMobile } = useSidebar();

  const isCollapsedDesktop = state === "collapsed" && !isMobile;
  const displayName = user || t("account");
  const initials = displayName.slice(0, 1).toUpperCase();
  const version = data.summary?.version;

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuButton
                size="lg"
                aria-label={`${displayName} — ${t("userMenuLabel")}`}
                title={
                  isCollapsedDesktop
                    ? `${displayName} (${t("userMenuLabel")})`
                    : undefined
                }
                className="data-popup-open:bg-sidebar-accent data-popup-open:text-sidebar-accent-foreground"
              />
            }
          >
            <Avatar className="size-8 shrink-0 rounded-lg">
              <AvatarFallback className="rounded-lg bg-primary font-mono text-xs font-medium text-primary-foreground uppercase">
                {initials}
              </AvatarFallback>
            </Avatar>
            <div className="grid min-w-0 flex-1 text-left text-sm leading-tight whitespace-nowrap transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none group-data-[collapsible=icon]:pointer-events-none group-data-[collapsible=icon]:-translate-x-1 group-data-[collapsible=icon]:opacity-0">
              <span className="truncate font-medium">{displayName}</span>
              <span className="truncate text-xs text-muted-foreground">
                {t("account")}
                {version ? ` · v${version}` : ""}
              </span>
            </div>
            <ChevronsUpDownIcon className="ml-auto transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none group-data-[collapsible=icon]:pointer-events-none group-data-[collapsible=icon]:-translate-x-1 group-data-[collapsible=icon]:opacity-0" />
          </DropdownMenuTrigger>

          <DropdownMenuContent
            side={isCollapsedDesktop ? "right" : "top"}
            align={isCollapsedDesktop ? "end" : "start"}
            sideOffset={isCollapsedDesktop ? 8 : 6}
            className={cn(
              "rounded-lg",
              isCollapsedDesktop
                ? "w-60 min-w-60"
                : "w-(--anchor-width) min-w-60",
            )}
          >
            <DropdownMenuGroup>
              <DropdownMenuLabel className="p-0 font-normal">
                <div className="flex items-center gap-2.5 px-2 py-1.5 text-left text-sm">
                  <Avatar className="rounded-lg">
                    <AvatarFallback className="rounded-lg bg-primary font-mono text-xs font-medium text-primary-foreground uppercase">
                      {initials}
                    </AvatarFallback>
                  </Avatar>
                  <div className="grid flex-1 text-left text-sm leading-tight">
                    <span className="truncate font-medium text-foreground">
                      {displayName}
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {t("account")} · {t("appName")}
                      {version ? ` v${version}` : ""}
                    </span>
                  </div>
                </div>
              </DropdownMenuLabel>
            </DropdownMenuGroup>

            <DropdownMenuSeparator />

            <DropdownMenuGroup>
              <DropdownMenuItem
                onClick={() => {
                  setOpenMobile(false);
                  onNavigateSettings();
                }}
              >
                <SettingsIcon />
                <span>{t("navSettings")}</span>
              </DropdownMenuItem>

              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  {resolvedScheme === "dark" ? <MoonIcon /> : <SunIcon />}
                  <span>{t("themeLabel")}</span>
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-44">
                  <DropdownMenuRadioGroup
                    value={mode}
                    onValueChange={(next) => {
                      const val = next as ThemeMode;
                      if (val === "system" || val === "light" || val === "dark") {
                        setMode(val);
                      }
                    }}
                  >
                    <DropdownMenuRadioItem value="system">
                      <MonitorIcon />
                      <span>{t("themeSystem")}</span>
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="light">
                      <SunIcon />
                      <span>{t("themeLight")}</span>
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="dark">
                      <MoonIcon />
                      <span>{t("themeDark")}</span>
                    </DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuSubContent>
              </DropdownMenuSub>

              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <LanguagesIcon />
                  <span>{t("langLabel")}</span>
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-40">
                  <DropdownMenuRadioGroup
                    value={lang}
                    onValueChange={(next) => {
                      const val = next as Lang;
                      if (val === "zh" || val === "en") {
                        setLang(val);
                      }
                    }}
                  >
                    <DropdownMenuRadioItem value="zh">
                      简体中文
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="en">
                      English
                    </DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuSubContent>
              </DropdownMenuSub>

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
                onClick={() => {
                  setOpenMobile(false);
                  void logout();
                }}
              >
                <LogOutIcon />
                <span>{t("logout")}</span>
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
