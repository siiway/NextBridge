import { useEffect, useState } from "react";
import { SearchIcon } from "lucide-react";
import { SidebarTrigger, useSidebar } from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { LanguageToggle } from "@/components/language-toggle";
import { ThemeToggle } from "@/components/theme-toggle";
import { useI18n } from "@/context/i18n-context";
import { navigationItems, type NavigateTarget } from "@/lib/navigation";
import type { NavTarget } from "@/lib/types";
import { LiveStatus } from "./LiveStatus";
import { QuickJump } from "./QuickJump";

export function TopBar({ activeNav, go }: { activeNav: NavTarget; go: NavigateTarget }) {
  const { state } = useSidebar();
  const { t } = useI18n();
  const [cmdOpen, setCmdOpen] = useState(false);
  const current = navigationItems.find((item) => item.id === activeNav)!;
  const label = t(current.labelKey);
  const subTitle = activeNav.includes(":") ? label : undefined;
  const title = !subTitle ? label : t(activeNav.startsWith("runtime:") ? "navRuntime" : "navActivity");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.defaultPrevented) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        if (document.querySelector("[role=dialog][data-state=open], [role=alertdialog]") && !cmdOpen)
          return;
        e.preventDefault();
        setCmdOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cmdOpen]);

  return (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-2 border-b bg-background/95 px-4 backdrop-blur transition-colors duration-200">
      <div className="flex min-w-0 items-center gap-2">
        <SidebarTrigger
          aria-label={t(state === "collapsed" ? "expandSidebar" : "collapseSidebar")}
          className="hidden md:inline-flex"
        />
        <Separator orientation="vertical" className="hidden h-5 md:block" />
        <Breadcrumb className="min-w-0">
          <BreadcrumbList className="flex-nowrap">
            <BreadcrumbItem className="hidden min-w-0 sm:inline-flex">
              <span className="truncate text-muted-foreground">{t("appName")}</span>
            </BreadcrumbItem>
            <BreadcrumbSeparator className="hidden shrink-0 sm:block" />
            <BreadcrumbItem className="min-w-0">
              {subTitle ? (
                <span className="truncate text-muted-foreground">{title}</span>
              ) : (
                <BreadcrumbPage className="truncate">{title}</BreadcrumbPage>
              )}
            </BreadcrumbItem>
            {subTitle && (
              <>
                <BreadcrumbSeparator className="shrink-0" />
                <BreadcrumbItem className="min-w-0">
                  <BreadcrumbPage className="truncate">{subTitle}</BreadcrumbPage>
                </BreadcrumbItem>
              </>
            )}
          </BreadcrumbList>
        </Breadcrumb>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <Button
          variant="ghost"
          size="icon"
          aria-label={t("commandTitle")}
          onClick={() => setCmdOpen(true)}
          className="sm:hidden"
        >
          <SearchIcon />
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setCmdOpen(true)}
          className="hidden gap-2 sm:flex"
        >
          <SearchIcon data-icon="inline-start" />
          <span className="text-muted-foreground">{t("commandTrigger")}</span>
          <Badge variant="secondary" className="font-mono text-xs">
            ⌘K
          </Badge>
        </Button>
        <LiveStatus go={go} />
        <LanguageToggle />
        <ThemeToggle />
      </div>
      <QuickJump cmdOpen={cmdOpen} setCmdOpen={setCmdOpen} go={go} />
    </header>
  );
}
