import * as React from "react";
import { toast } from "sonner";
import { api, setUnauthorizedHandler } from "@/lib/api";
import { normalizeConfigFormat } from "@/lib/config-format";
import { liveStream, type StreamState } from "@/lib/sse";
import type {
  AppDataSnapshot,
  LiveBridgeMessageEvent,
  LogEntry,
} from "@/lib/types";
import { useI18n } from "./i18n-context";

type AuthState = "checking" | "anon" | "authed";

interface AppDataContextValue {
  authState: AuthState;
  user: string;
  streamState: StreamState;
  loadingData: boolean;
  reloading: boolean;
  data: AppDataSnapshot;
  liveLogs: LogEntry[];
  latestMessage: LiveBridgeMessageEvent | null;
  loginSuccess: (user: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshAll: () => Promise<void>;
  reloadAll: () => Promise<void>;
}

const EMPTY_SNAPSHOT: AppDataSnapshot = {
  summary: null,
  drivers: {},
  plugins: {},
  platforms: [],
  rules: [],
  rulesPath: null,
  rulesFormat: "json",
  rulesSha: null,
  config: {},
  configPath: null,
  configFormat: "yaml",
  configSha: null,
};

const AppDataContext = React.createContext<AppDataContextValue | null>(null);

export function AppDataProvider({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const [authState, setAuthState] = React.useState<AuthState>("checking");
  const [user, setUser] = React.useState("");
  const [streamState, setStreamState] = React.useState<StreamState>("offline");
  const [loadingData, setLoadingData] = React.useState(false);
  const [reloading, setReloading] = React.useState(false);
  const [data, setData] = React.useState<AppDataSnapshot>(EMPTY_SNAPSHOT);
  const [liveLogs, setLiveLogs] = React.useState<LogEntry[]>([]);
  const [latestMessage, setLatestMessage] =
    React.useState<LiveBridgeMessageEvent | null>(null);

  const lightTimerRef = React.useRef<number | null>(null);
  const authStateRef = React.useRef<AuthState>(authState);
  authStateRef.current = authState;

  const refreshAll = React.useCallback(async () => {
    setLoadingData(true);
    try {
      const [summary, drivers, plugins, platforms, rules, config] =
        await Promise.all([
          api.getSummary(),
          api.getDrivers(),
          api.getPlugins(),
          api.getPlatforms(),
          api.getRules(),
          api.getConfig(),
        ]);
      setData({
        summary,
        drivers: drivers.drivers,
        plugins: plugins.plugins,
        platforms: platforms.platforms,
        rules: rules.rules,
        rulesPath: rules.path,
        rulesFormat: normalizeConfigFormat(rules.format, rules.path),
        rulesSha: rules.sha256,
        config: config.config,
        configPath: config.path,
        configFormat: normalizeConfigFormat(config.format, config.path),
        configSha: config.sha256,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("actionFailed"));
    } finally {
      setLoadingData(false);
    }
  }, [t]);

  const scheduleLightRefresh = React.useCallback(() => {
    if (lightTimerRef.current !== null) return;
    lightTimerRef.current = window.setTimeout(async () => {
      lightTimerRef.current = null;
      if (authStateRef.current !== "authed") return;
      try {
        const [summary, drivers, plugins] = await Promise.all([
          api.getSummary(),
          api.getDrivers(),
          api.getPlugins(),
        ]);
        setData((prev) => ({
          ...prev,
          summary,
          drivers: drivers.drivers,
          plugins: plugins.plugins,
        }));
      } catch {
        // ignore transient refresh errors
      }
    }, 600);
  }, []);

  const enterAuthed = React.useCallback(async () => {
    await refreshAll();
    try {
      const logRes = await api.getLogs({ limit: 150 });
      setLiveLogs(logRes.logs);
    } catch {
      // ignore
    }
    liveStream.start();
  }, [refreshAll]);

  const loginSuccess = React.useCallback(
    async (username: string) => {
      setUser(username);
      setAuthState("authed");
      await enterAuthed();
    },
    [enterAuthed],
  );

  const logout = React.useCallback(async () => {
    liveStream.stop();
    try {
      await api.logout();
    } catch {
      // ignore
    }
    setUser("");
    setAuthState("anon");
    setData(EMPTY_SNAPSHOT);
    setLiveLogs([]);
  }, []);

  const reloadAll = React.useCallback(async () => {
    setReloading(true);
    try {
      await api.reloadAll();
      await refreshAll();
      toast.success(t("reloadDone"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("actionFailed"));
    } finally {
      setReloading(false);
    }
  }, [refreshAll, t]);

  React.useEffect(() => {
    setUnauthorizedHandler(() => {
      if (authStateRef.current === "authed") {
        liveStream.stop();
        setAuthState("anon");
      }
    });

    const unsubState = liveStream.onState(setStreamState);
    const unsubEvent = liveStream.onEvent((evName, payload) => {
      if (evName === "log" && payload) {
        setLiveLogs((prev) => [...prev.slice(-399), payload as LogEntry]);
      } else if (evName === "bridge.message" && payload) {
        setLatestMessage(payload as LiveBridgeMessageEvent);
      } else if (
        evName.startsWith("driver.") ||
        evName.startsWith("plugin.") ||
        evName === "health_changed"
      ) {
        scheduleLightRefresh();
      }
    });

    let cancelled = false;
    (async () => {
      try {
        const me = await api.checkAuth();
        if (cancelled) return;
        if (me.authenticated) {
          setUser(me.user || "admin");
          setAuthState("authed");
          await enterAuthed();
        } else {
          setAuthState("anon");
        }
      } catch {
        if (!cancelled) setAuthState("anon");
      }
    })();

    return () => {
      cancelled = true;
      unsubState();
      unsubEvent();
      liveStream.stop();
      if (lightTimerRef.current !== null) {
        window.clearTimeout(lightTimerRef.current);
      }
    };
  }, [enterAuthed, scheduleLightRefresh]);

  const value = React.useMemo(
    () => ({
      authState,
      user,
      streamState,
      loadingData,
      reloading,
      data,
      liveLogs,
      latestMessage,
      loginSuccess,
      logout,
      refreshAll,
      reloadAll,
    }),
    [
      authState,
      user,
      streamState,
      loadingData,
      reloading,
      data,
      liveLogs,
      latestMessage,
      loginSuccess,
      logout,
      refreshAll,
      reloadAll,
    ],
  );

  return (
    <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>
  );
}

export function useAppData(): AppDataContextValue {
  const ctx = React.useContext(AppDataContext);
  if (!ctx) throw new Error("useAppData must be used within AppDataProvider");
  return ctx;
}
