import * as React from "react";
import { HashRouter, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { Toaster } from "@/components/ui/sonner";
import { Spinner } from "@/components/ui/spinner";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AppDataProvider } from "@/context/app-data-context";
import { AppSettingsProvider } from "@/context/app-settings";
import { AuthProvider, useAuth } from "@/context/auth";
import { I18nProvider, useI18n } from "@/context/i18n-context";
import { ThemeProvider } from "@/context/theme-context";
import { UnsavedChangesProvider, useUnsavedChanges } from "@/context/unsaved-changes";
import { LoginPage } from "@/pages/Login";
import { TopLoadingBar } from "@/components/layout/TopLoadingBar";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/layout/AppSidebar";
import { MobileBottomNav } from "@/components/layout/MobileBottomNav";
import { TopBar } from "@/components/layout/TopBar";
import {
  pathFor,
  pinnedItems,
  targetFor,
  type EditorIntent,
  type NavigateTarget,
} from "@/lib/navigation";
import { cn } from "@/lib/utils";

function PageLoadError() {
  const { t } = useI18n();
  return (
    <div role="alert" className="flex flex-col items-center gap-3 py-12">
      {t("pageLoadFailed")}
      <Button variant="outline" onClick={() => window.location.reload()}>
        {t("refresh")}
      </Button>
    </div>
  );
}

function lazyView<Props extends object>(load: () => Promise<React.ComponentType<Props>>) {
  return React.lazy<React.ComponentType<Props>>(async () => {
    try {
      return { default: await load() };
    } catch {
      return { default: PageLoadError };
    }
  });
}

const ActivityView = lazyView(async () => (await import("@/views/activity-view")).ActivityView);
const OverviewView = lazyView(async () => (await import("@/views/overview-view")).OverviewView);
const RulesView = lazyView(async () => (await import("@/views/rules-view")).RulesView);
const RuntimeView = lazyView(async () => (await import("@/views/runtime-view")).RuntimeView);
const SettingsView = lazyView(async () => (await import("@/views/settings-view")).SettingsView);

function ConsoleLayout() {
  const { t } = useI18n();
  const { pathname, state } = useLocation();
  const navigate = useNavigate();
  const unsaved = useUnsavedChanges();
  const activeNav = targetFor(pathname);
  const intent = state as EditorIntent | null;
  const go = React.useCallback<NavigateTarget>(
    (target, action) => {
      const path = pathFor(target);
      if (path === pathname && !action) return;
      unsaved.confirm(() => {
        navigate(path, { state: action ?? null, replace: pathname === path });
      });
    },
    [navigate, pathname, unsaved],
  );
  const clearIntent = React.useCallback(() => {
    if (state) navigate(pathname, { replace: true, state: null });
  }, [navigate, pathname, state]);

  const page = React.useRef<HTMLDivElement>(null);
  const index = pinnedItems.findIndex((item) => item.id === activeNav);
  const previous = React.useRef(index);
  const [animation, setAnimation] = React.useState("app-page-enter");
  React.useLayoutEffect(() => {
    const prev = previous.current;
    previous.current = index;
    setAnimation(
      prev === index || prev < 0 || index < 0
        ? "app-page-enter"
        : index > prev
          ? "app-page-slide-from-right"
          : "app-page-slide-from-left",
    );
    window.scrollTo({ top: 0, behavior: "instant" });
    page.current?.focus({ preventScroll: true });
  }, [pathname, index]);

  if (pathname !== pathFor(activeNav)) return <Navigate to="/overview" replace />;
  const runtimeTab = activeNav === "runtime:plugins" ? "plugins" : "drivers";
  const activityTab =
    activeNav === "activity:bindings" ? "bindings" : activeNav === "activity:audit" ? "audit" : "logs";
  const routeKey = activeNav.split(":")[0];

  return (
    <SidebarProvider defaultOpen={!document.cookie.split("; ").includes("sidebar_state=false")}>
      <AppSidebar activeNav={activeNav} />
      <SidebarInset className="min-w-0">
        <TopBar activeNav={activeNav} go={go} />
        <div className="grid min-w-0 flex-1 grid-cols-1">
          <div
            ref={page}
            data-page-focus=""
            tabIndex={-1}
            className="relative z-0 col-start-1 row-start-1 flex min-w-0 flex-col overflow-x-clip p-4 pb-[calc(7.25rem+env(safe-area-inset-bottom))] outline-none md:p-6"
          >
            <React.Suspense fallback={<Spinner className="m-auto" aria-label={t("loading")} />}>
              <div key={routeKey} className={cn(animation, "flex min-w-0 flex-1 flex-col")}>
                <Routes>
                  <Route
                    path="/overview"
                    element={
                      <OverviewView
                        onNavigateTarget={go}
                        onOpenRule={(id) => go("rules", { editor: "rule", id })}
                        onOpenDriver={(id) => go("runtime:drivers", { editor: "driver", id })}
                      />
                    }
                  />
                  <Route
                    path="/rules"
                    element={
                      <RulesView
                        focusRuleId={intent?.editor === "rule" ? (intent.id ?? "") : ""}
                        initialNewRule={intent?.editor === "rule" && !intent.id}
                        initialOpenSim={intent?.editor === "simulate"}
                        onClearTriggers={clearIntent}
                      />
                    }
                  />
                  <Route
                    path="/runtime/:tab"
                    element={
                      <RuntimeView
                        activeTab={runtimeTab}
                        onTabChange={(tab) => go(`runtime:${tab}`)}
                        focusDriverId={intent?.editor === "driver" ? (intent.id ?? "") : ""}
                        initialAddDriver={intent?.editor === "driver" && !intent.id}
                        onClearTriggers={clearIntent}
                      />
                    }
                  />
                  <Route
                    path="/activity/:tab"
                    element={
                      <ActivityView
                        activeTab={activityTab}
                        onTabChange={(tab) => go(`activity:${tab}`)}
                      />
                    }
                  />
                  <Route path="/settings" element={<SettingsView />} />
                </Routes>
              </div>
            </React.Suspense>
          </div>
          <PageToasterViewport />
        </div>
      </SidebarInset>
      <MobileBottomNav activeNav={activeNav} onNavigateTarget={go} />
    </SidebarProvider>
  );
}

function PageToasterViewport() {
  return (
    <div className="pointer-events-none sticky top-14 z-60 col-start-1 row-start-1 h-[calc(100svh-3.5rem)] max-h-full w-full p-4 pb-[calc(7rem+env(safe-area-inset-bottom))] md:pb-4">
      <div data-page-toaster="" className="relative size-full">
        <Toaster position="top-right" closeButton richColors offset={0} mobileOffset={0} />
      </div>
    </div>
  );
}

function SessionRoutes() {
  const { user, checking } = useAuth();
  const { t } = useI18n();
  if (checking)
    return (
      <div className="grid min-h-svh place-items-center">
        <Spinner aria-label={t("loading")} />
      </div>
    );
  if (!user) return <LoginPage />;
  return (
    <AppDataProvider>
      <UnsavedChangesProvider>
        <ConsoleLayout />
      </UnsavedChangesProvider>
    </AppDataProvider>
  );
}

function RouterShell() {
  const { pathname } = useLocation();
  return (
    <>
      <TopLoadingBar route={pathname} />
      <SessionRoutes />
    </>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <I18nProvider>
        <AuthProvider>
          <AppSettingsProvider>
            <TooltipProvider>
              <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
                <RouterShell />
              </HashRouter>
            </TooltipProvider>
          </AppSettingsProvider>
        </AuthProvider>
      </I18nProvider>
    </ThemeProvider>
  );
}
