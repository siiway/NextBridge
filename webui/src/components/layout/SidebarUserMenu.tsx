import { useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/context/auth";
import {
  BookOpenIcon,
  WallpaperIcon,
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
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from "@/components/ui/sidebar";
import { useAppData } from "@/context/app-data-context";
import { useI18n } from "@/context/i18n-context";
import { useTheme } from "@/context/theme-context";
import { docUrl } from "@/lib/docs-catalog";

export function SidebarUserMenu() {
  const navigate = useNavigate();
  const { lang, setLang, t } = useI18n();
  const { mode, resolvedScheme, setMode } = useTheme();
  const { user, logout } = useAuth();
  const { data } = useAppData();
  const { isMobile, state, setOpenMobile } = useSidebar();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const pressInnerRef = useRef<HTMLSpanElement>(null);
  const openSideways = !isMobile && state === "collapsed";
  const displayName = user || t("account");
  const version = data.summary?.version;

  function playTriggerPress() {
    const el = pressInnerRef.current;
    if (!el) return;
    el.classList.remove("app-tap-press");
    void el.offsetWidth;
    el.classList.add("app-tap-press");
  }

  const avatar = (
    <Avatar className="size-8 shrink-0 rounded-lg">
      <AvatarFallback className="rounded-lg bg-primary/12 font-medium text-primary">
        {displayName.slice(0, 2).toUpperCase()}
      </AvatarFallback>
    </Avatar>
  );
  const themeOptions = (
    <DropdownMenuRadioGroup
      aria-label={t("themeLabel")}
      value={mode}
      onValueChange={(next) => {
        if (next === "system" || next === "light" || next === "dark") setMode(next);
      }}
    >
      <DropdownMenuRadioItem className="max-md:min-h-11" value="system">
        <MonitorIcon /> {t("themeSystem")}
      </DropdownMenuRadioItem>
      <DropdownMenuRadioItem className="max-md:min-h-11" value="light">
        <SunIcon /> {t("themeLight")}
      </DropdownMenuRadioItem>
      <DropdownMenuRadioItem className="max-md:min-h-11" value="dark">
        <MoonIcon /> {t("themeDark")}
      </DropdownMenuRadioItem>
    </DropdownMenuRadioGroup>
  );
  const languageOptions = (
    <DropdownMenuRadioGroup
      aria-label={t("langLabel")}
      value={lang}
      onValueChange={(next) => {
        if (next === "zh" || next === "en") setLang(next);
      }}
    >
      <DropdownMenuRadioItem className="max-md:min-h-11" value="zh">
        简体中文
      </DropdownMenuRadioItem>
      <DropdownMenuRadioItem className="max-md:min-h-11" value="en">
        English
      </DropdownMenuRadioItem>
    </DropdownMenuRadioGroup>
  );

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              ref={triggerRef}
              size="lg"
              data-tap-animated=""
              aria-label={`${displayName} — ${t("userMenuLabel")}`}
              tooltip={openSideways ? displayName : undefined}
              onPointerDown={playTriggerPress}
              className="transition-colors duration-150 data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
            >
              <span
                ref={pressInnerRef}
                onAnimationEnd={(event) => {
                  if (event.animationName === "app-tap-press")
                    event.currentTarget.classList.remove("app-tap-press");
                }}
                className="flex min-w-0 flex-1 items-center gap-2 group-data-[collapsible=icon]:gap-0"
              >
                {avatar}
                <span className="grid min-w-0 flex-1 text-left text-sm leading-tight transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none group-data-[collapsible=icon]:pointer-events-none group-data-[collapsible=icon]:-translate-x-1.5 group-data-[collapsible=icon]:opacity-0">
                  <span className="truncate font-medium">{displayName}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {t("account")}
                    {version ? ` · v${version}` : ""}
                  </span>
                </span>
                <ChevronsUpDownIcon className="ml-auto transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none group-data-[collapsible=icon]:-translate-x-1.5 group-data-[collapsible=icon]:opacity-0" />
              </span>
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="app-user-menu-content w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg"
            side={openSideways ? "right" : "top"}
            align={openSideways ? "end" : "start"}
            sideOffset={openSideways ? 8 : 6}
            onPointerDownOutside={(event) => {
              const { clientX, clientY } = event.detail.originalEvent;
              const rect = triggerRef.current?.getBoundingClientRect();
              if (
                rect &&
                clientX >= rect.left &&
                clientX <= rect.right &&
                clientY >= rect.top &&
                clientY <= rect.bottom
              ) {
                playTriggerPress();
              }
            }}
          >
            <DropdownMenuGroup>
              <DropdownMenuLabel className="flex items-center gap-2.5 p-2 text-sm font-normal">
                {avatar}
                <span className="grid min-w-0 flex-1 leading-tight">
                  <span className="truncate font-medium text-foreground">{displayName}</span>
                  <span className="truncate text-xs">
                    {t("account")} · {t("appName")}
                    {version ? ` v${version}` : ""}
                  </span>
                </span>
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem
                className="max-md:min-h-11"
                onSelect={() => {
                  setOpenMobile(false);
                  navigate("/settings");
                }}
              >
                <SettingsIcon /> {t("navSettings")}
              </DropdownMenuItem>
              <DropdownMenuItem
                className="max-md:min-h-11"
                onSelect={() => {
                  setOpenMobile(false);
                  navigate("/login", { state: { preview: true } });
                }}
              >
                <WallpaperIcon /> {t("auth.preview")}
              </DropdownMenuItem>
              {isMobile ? (
                <>
                  <DropdownMenuLabel>{t("themeLabel")}</DropdownMenuLabel>
                  {themeOptions}
                  <DropdownMenuLabel>{t("langLabel")}</DropdownMenuLabel>
                  {languageOptions}
                  <DropdownMenuSeparator />
                </>
              ) : (
                <>
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger>
                      {resolvedScheme === "dark" ? <MoonIcon /> : <SunIcon />}
                      {t("themeLabel")}
                    </DropdownMenuSubTrigger>
                    <DropdownMenuPortal>
                      <DropdownMenuSubContent className="w-44">{themeOptions}</DropdownMenuSubContent>
                    </DropdownMenuPortal>
                  </DropdownMenuSub>
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger>
                      <LanguagesIcon /> {t("langLabel")}
                    </DropdownMenuSubTrigger>
                    <DropdownMenuPortal>
                      <DropdownMenuSubContent className="w-40">{languageOptions}</DropdownMenuSubContent>
                    </DropdownMenuPortal>
                  </DropdownMenuSub>
                </>
              )}
              <DropdownMenuItem asChild className="max-md:min-h-11">
                <a href={docUrl(lang, "getting-started")} target="_blank" rel="noopener noreferrer">
                  <BookOpenIcon /> {t("officialDocs")}
                  <ExternalLinkIcon className="ml-auto opacity-60" />
                </a>
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem
                variant="destructive"
                className="max-md:min-h-11"
                onSelect={() => {
                  setOpenMobile(false);
                  void logout();
                }}
              >
                <LogOutIcon /> {t("logout")}
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
