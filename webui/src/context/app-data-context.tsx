import * as React from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { normalizeConfigFormat } from "@/lib/config-format";
import { liveStream, type StreamState } from "@/lib/sse";
import type { AppDataSnapshot, LiveBridgeMessageEvent, LogEntry } from "@/lib/types";
import { useI18n } from "./i18n-context";

interface AppDataContextValue {
  streamState: StreamState;
  loadingData: boolean;
  reloading: boolean;
  data: AppDataSnapshot;
  liveLogs: LogEntry[];
  latestMessage: LiveBridgeMessageEvent | null;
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
  const [streamState, setStreamState] = React.useState<StreamState>("offline");
  const [loadingData, setLoadingData] = React.useState(false);
  const [reloading, setReloading] = React.useState(false);
  const [data, setData] = React.useState<AppDataSnapshot>(EMPTY_SNAPSHOT);
  const [liveLogs, setLiveLogs] = React.useState<LogEntry[]>([]);
  const [latestMessage, setLatestMessage] = React.useState<LiveBridgeMessageEvent | null>(null);

  // Stay subscribed while the user switches languages or tabs.
  const translator = React.useRef(t);
  translator.current = t;
  const requestId = React.useRef(0);
  const logLimit = React.useRef(300);

  const refreshAll = React.useCallback(async () => {
    const id = ++requestId.current;
    setLoadingData(true);
    try {
      const [summary, drivers, plugins, platforms, rules, config] = await Promise.all([
        api.getSummary(),
        api.getDrivers(),
        api.getPlugins(),
        api.getPlatforms(),
        api.getRules(),
        api.getConfig(),
      ]);
      if (id !== requestId.current) return;
      logLimit.current = summary.log_memory_limit;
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
      if (id === requestId.current)
        toast.error(err instanceof Error ? err.message : translator.current("actionFailed"));
    } finally {
      if (id === requestId.current) setLoadingData(false);
    }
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
    let disposed = false;
    let timer: number | undefined;
    function scheduleLightRefresh() {
      if (timer !== undefined) return;
      timer = window.setTimeout(async () => {
        timer = undefined;
        const id = requestId.current;
        try {
          const [summary, drivers, plugins] = await Promise.all([
            api.getSummary(),
            api.getDrivers(),
            api.getPlugins(),
          ]);
          if (!disposed && id === requestId.current) {
            setData((prev) => ({
              ...prev,
              summary,
              drivers: drivers.drivers,
              plugins: plugins.plugins,
            }));
          }
        } catch {
          // Keep the last complete snapshot when a background request fails.
        }
      }, 600);
    }

    const unsubState = liveStream.onState(setStreamState);
    const unsubEvent = liveStream.onEvent((evName, payload) => {
      if (evName === "log" && payload) {
        setLiveLogs((prev) => [...prev, payload as LogEntry].slice(-logLimit.current));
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

    async function connect() {
      await Promise.all([
        refreshAll(),
        api
          .getLogs({ limit: 300 })
          .then(({ logs }) => {
            if (!disposed) setLiveLogs(logs);
          })
          .catch(() => undefined),
      ]);
      if (!disposed) liveStream.start();
    }
    void connect();
    return () => {
      disposed = true;
      requestId.current++;
      window.clearTimeout(timer);
      unsubState();
      unsubEvent();
      liveStream.stop();
    };
  }, [refreshAll]);

  const value = React.useMemo(
    () => ({
      streamState,
      loadingData,
      reloading,
      data,
      liveLogs,
      latestMessage,
      refreshAll,
      reloadAll,
    }),
    [streamState, loadingData, reloading, data, liveLogs, latestMessage, refreshAll, reloadAll],
  );

  return <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>;
}

export function useAppData(): AppDataContextValue {
  const ctx = React.useContext(AppDataContext);
  if (!ctx) throw new Error("useAppData must be used within AppDataProvider");
  return ctx;
}
