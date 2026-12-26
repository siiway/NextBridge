import * as React from "react";
import { flushSync } from "react-dom";
import { AppShell } from "@/components/app-shell";
import { BrandLogo } from "@/components/brand-logo";
import { CommandPalette } from "@/components/command-palette";
import { LoginView } from "@/components/login-view";
import { Toaster } from "@/components/ui/sonner";
import { Spinner } from "@/components/ui/spinner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AppDataProvider, useAppData } from "@/context/app-data-context";
import { I18nProvider } from "@/context/i18n-context";
import { ThemeProvider, useTheme } from "@/context/theme-context";
import type { ActivityTab, NavTarget, RouteId, RuntimeTab } from "@/lib/types";
import { ActivityView } from "@/views/activity-view";
import { OverviewView } from "@/views/overview-view";
import { RulesView } from "@/views/rules-view";
import { RuntimeView } from "@/views/runtime-view";
import { SettingsView } from "@/views/settings-view";

interface ParsedLocation {
  route: RouteId;
  runtimeTab: RuntimeTab;
  activityTab: ActivityTab;
}

function parseHashLocation(): ParsedLocation {
  const raw = window.location.hash.replace(/^#\/?/, "").trim();
  const [head, sub] = raw.split("/");
  if (head === "rules") {
    return { route: "rules", runtimeTab: "drivers", activityTab: "logs" };
  }
  if (head === "runtime") {
    return {
      route: "runtime",
      runtimeTab: sub === "plugins" ? "plugins" : "drivers",
      activityTab: "logs",
    };
  }
  if (head === "activity") {
    const activityTab: ActivityTab =
      sub === "audit" ? "audit" : sub === "bindings" ? "bindings" : "logs";
    return { route: "activity", runtimeTab: "drivers", activityTab };
  }
  if (head === "settings") {
    return { route: "settings", runtimeTab: "drivers", activityTab: "logs" };
  }
  return { route: "overview", runtimeTab: "drivers", activityTab: "logs" };
}

function toHash(target: NavTarget): string {
  switch (target) {
    case "overview":
      return "#/overview";
    case "rules":
      return "#/rules";
    case "runtime:drivers":
      return "#/runtime/drivers";
    case "runtime:plugins":
      return "#/runtime/plugins";
    case "activity:logs":
      return "#/activity/logs";
    case "activity:audit":
      return "#/activity/audit";
    case "activity:bindings":
      return "#/activity/bindings";
    case "settings":
      return "#/settings";
  }
}

function getActiveNav(
  route: RouteId,
  runtimeTab: RuntimeTab,
  activityTab: ActivityTab,
): NavTarget {
  if (route === "runtime") return runtimeTab === "plugins" ? "runtime:plugins" : "runtime:drivers";
  if (route === "activity") {
    if (activityTab === "audit") return "activity:audit";
    if (activityTab === "bindings") return "activity:bindings";
    return "activity:logs";
  }
  return route;
}

function supportsViewTransitions(): boolean {
  return (
    typeof document !== "undefined" &&
    typeof document.startViewTransition === "function"
  );
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function ConsoleApp() {
  const { authState } = useAppData();
  const { resolvedScheme } = useTheme();
  const initial = React.useMemo(parseHashLocation, []);
  const [route, setRoute] = React.useState<RouteId>(initial.route);
  const [runtimeTab, setRuntimeTab] = React.useState<RuntimeTab>(initial.runtimeTab);
  const [activityTab, setActivityTab] = React.useState<ActivityTab>(initial.activityTab);
  const [commandOpen, setCommandOpen] = React.useState(false);

  const [focusRuleId, setFocusRuleId] = React.useState("");
  const [triggerNewRule, setTriggerNewRule] = React.useState(false);
  const [triggerOpenSim, setTriggerOpenSim] = React.useState(false);
  const [focusDriverId, setFocusDriverId] = React.useState("");
  const [triggerAddDriver, setTriggerAddDriver] = React.useState(false);

  const activeNav = getActiveNav(route, runtimeTab, activityTab);
  const activeNavRef = React.useRef<NavTarget>(activeNav);
  activeNavRef.current = activeNav;
  const routeRef = React.useRef<RouteId>(route);
  routeRef.current = route;
  const pageContainerRef = React.useRef<HTMLDivElement | null>(null);
  const hasVT = React.useMemo(supportsViewTransitions, []);

  const runPageTransition = React.useCallback(
    (update: () => void, { routeChanged }: { routeChanged: boolean }) => {
      const canVT = supportsViewTransitions() && !prefersReducedMotion();
      const apply = () => {
        update();
        if (routeChanged) {
          window.scrollTo({ top: 0, behavior: "instant" });
        }
      };
      const focusPage = () => {
        if (routeChanged) {
          pageContainerRef.current?.focus({ preventScroll: true });
        }
      };

      if (canVT) {
        const transition = document.startViewTransition(() => {
          flushSync(apply);
        });
        void transition.finished.catch(() => {}).finally(focusPage);
      } else {
        apply();
        requestAnimationFrame(focusPage);
      }
    },
    [],
  );

  React.useEffect(() => {
    const onHash = () => {
      const parsed = parseHashLocation();
      const nextNav = getActiveNav(parsed.route, parsed.runtimeTab, parsed.activityTab);
      if (nextNav === activeNavRef.current) return;
      const routeChanged = parsed.route !== routeRef.current;
      activeNavRef.current = nextNav;
      routeRef.current = parsed.route;
      runPageTransition(
        () => {
          setRoute(parsed.route);
          if (parsed.route === "runtime") setRuntimeTab(parsed.runtimeTab);
          if (parsed.route === "activity") setActivityTab(parsed.activityTab);
        },
        { routeChanged },
      );
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [runPageTransition]);

  const navigateTarget = React.useCallback(
    (target: NavTarget) => {
      if (target === activeNavRef.current) return;
      const nextRoute: RouteId = target.startsWith("runtime:")
        ? "runtime"
        : target.startsWith("activity:")
          ? "activity"
          : (target as RouteId);
      const routeChanged = nextRoute !== routeRef.current;
      activeNavRef.current = target;
      routeRef.current = nextRoute;

      runPageTransition(
        () => {
          switch (target) {
            case "overview":
              setRoute("overview");
              break;
            case "rules":
              setRoute("rules");
              break;
            case "runtime:drivers":
              setRoute("runtime");
              setRuntimeTab("drivers");
              break;
            case "runtime:plugins":
              setRoute("runtime");
              setRuntimeTab("plugins");
              break;
            case "activity:logs":
              setRoute("activity");
              setActivityTab("logs");
              break;
            case "activity:audit":
              setRoute("activity");
              setActivityTab("audit");
              break;
            case "activity:bindings":
              setRoute("activity");
              setActivityTab("bindings");
              break;
            case "settings":
              setRoute("settings");
              break;
          }
        },
        { routeChanged },
      );
      window.location.hash = toHash(target);
    },
    [runPageTransition],
  );

  const handleRuntimeTabChange = React.useCallback(
    (next: RuntimeTab) => {
      const target: NavTarget = next === "plugins" ? "runtime:plugins" : "runtime:drivers";
      if (target === activeNavRef.current) return;
      activeNavRef.current = target;
      runPageTransition(() => setRuntimeTab(next), { routeChanged: false });
      window.location.hash = next === "plugins" ? "#/runtime/plugins" : "#/runtime/drivers";
    },
    [runPageTransition],
  );

  const handleActivityTabChange = React.useCallback(
    (next: ActivityTab) => {
      const target: NavTarget =
        next === "audit"
          ? "activity:audit"
          : next === "bindings"
            ? "activity:bindings"
            : "activity:logs";
      if (target === activeNavRef.current) return;
      activeNavRef.current = target;
      runPageTransition(() => setActivityTab(next), { routeChanged: false });
      window.location.hash = `#/activity/${next}`;
    },
    [runPageTransition],
  );

  const clearRuleTriggers = React.useCallback(() => {
    setFocusRuleId("");
    setTriggerNewRule(false);
    setTriggerOpenSim(false);
  }, []);

  const clearDriverTriggers = React.useCallback(() => {
    setFocusDriverId("");
    setTriggerAddDriver(false);
  }, []);

  const openSimulator = React.useCallback(() => {
    setTriggerOpenSim(true);
    navigateTarget("rules");
  }, [navigateTarget]);

  return (
    <TooltipProvider>
      {authState === "checking" ? (
        <div className="flex min-h-svh flex-col items-center justify-center gap-4 bg-background">
          <BrandLogo className="size-10" />
          <Spinner className="size-5 text-muted-foreground" />
        </div>
      ) : authState === "anon" ? (
        <LoginView />
      ) : (
        <>
          <AppShell
            activeNav={activeNav}
            onNavigateTarget={navigateTarget}
            onOpenCommand={() => setCommandOpen(true)}
            onOpenSimulator={openSimulator}
            pageRef={pageContainerRef}
            pageTransitionKey={!hasVT ? activeNav : undefined}
          >
            {route === "overview" && (
              <OverviewView
                onOpenRule={(ruleId) => {
                  setFocusRuleId(ruleId);
                  navigateTarget("rules");
                }}
                onOpenDriver={(instId) => {
                  setFocusDriverId(instId);
                  navigateTarget("runtime:drivers");
                }}
                onNavigateTarget={navigateTarget}
              />
            )}
            {route === "rules" && (
              <RulesView
                focusRuleId={focusRuleId}
                initialNewRule={triggerNewRule}
                initialOpenSim={triggerOpenSim}
                onClearTriggers={clearRuleTriggers}
              />
            )}
            {route === "runtime" && (
              <RuntimeView
                focusDriverId={focusDriverId}
                initialAddDriver={triggerAddDriver}
                onClearTriggers={clearDriverTriggers}
                activeTab={runtimeTab}
                onTabChange={handleRuntimeTabChange}
              />
            )}
            {route === "activity" && (
              <ActivityView
                activeTab={activityTab}
                onTabChange={handleActivityTabChange}
              />
            )}
            {route === "settings" && <SettingsView />}
          </AppShell>

          <CommandPalette
            open={commandOpen}
            onOpenChange={setCommandOpen}
            onNavigateTarget={navigateTarget}
            onOpenRule={(ruleId) => {
              setFocusRuleId(ruleId);
              navigateTarget("rules");
            }}
            onNewRule={() => {
              setTriggerNewRule(true);
              navigateTarget("rules");
            }}
            onOpenSimulator={openSimulator}
            onOpenDriver={(instId) => {
              setFocusDriverId(instId);
              navigateTarget("runtime:drivers");
            }}
            onAddDriver={() => {
              setTriggerAddDriver(true);
              navigateTarget("runtime:drivers");
            }}
          />
        </>
      )}
      <Toaster theme={resolvedScheme} position="bottom-right" />
    </TooltipProvider>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <I18nProvider>
        <AppDataProvider>
          <ConsoleApp />
        </AppDataProvider>
      </I18nProvider>
    </ThemeProvider>
  );
}

export default App;
