import * as React from "react";
import type { ThemeMode } from "@/lib/types";

const THEME_STORAGE_KEY = "nb-theme";
const MOTION_STORAGE_KEY = "nb-motion";

interface ThemeContextValue {
  mode: ThemeMode;
  systemScheme: "light" | "dark";
  resolvedScheme: "light" | "dark";
  setMode: (mode: ThemeMode) => void;
  toggleQuick: () => void;
  motionEnabled: boolean;
  setMotionEnabled: (enabled: boolean) => void;
}

const ThemeContext = React.createContext<ThemeContextValue | null>(null);

function getSystemScheme(): "light" | "dark" {
  if (typeof window === "undefined") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function readStoredMode(): ThemeMode {
  try {
    const val = localStorage.getItem(THEME_STORAGE_KEY);
    if (val === "light" || val === "dark") return val;
  } catch {
    // ignore
  }
  return "system";
}

function readStoredMotion(): boolean {
  try {
    const val = localStorage.getItem(MOTION_STORAGE_KEY);
    if (val === "0") return false;
    if (val === "1") return true;
  } catch {
    // ignore
  }
  if (typeof window !== "undefined") {
    return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  return true;
}

function applyScheme(mode: ThemeMode, systemScheme: "light" | "dark") {
  const resolved = mode === "system" ? systemScheme : mode;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) {
    meta.content = mode === "system" ? "light dark" : mode;
  }
  document.documentElement.classList.toggle("dark", resolved === "dark");
  document.documentElement.classList.toggle("light", resolved === "light");
  document.documentElement.style.colorScheme = resolved;
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [mode, setModeState] = React.useState<ThemeMode>(readStoredMode);
  const [systemScheme, setSystemScheme] = React.useState<"light" | "dark">(getSystemScheme);
  const [motionEnabled, setMotionState] = React.useState<boolean>(readStoredMotion);

  const resolvedScheme = mode === "system" ? systemScheme : mode;

  React.useEffect(() => {
    applyScheme(mode, systemScheme);
  }, [mode, systemScheme]);

  React.useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (e: MediaQueryListEvent) => {
      setSystemScheme(e.matches ? "dark" : "light");
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  React.useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === THEME_STORAGE_KEY) {
        setModeState(e.newValue === "light" || e.newValue === "dark" ? e.newValue : "system");
      }
      if (e.key === MOTION_STORAGE_KEY) {
        setMotionState(e.newValue !== "0");
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const setMode = React.useCallback((next: ThemeMode) => {
    setModeState(next);
    try {
      if (next === "system") localStorage.removeItem(THEME_STORAGE_KEY);
      else localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const toggleQuick = React.useCallback(() => {
    const target: "light" | "dark" = resolvedScheme === "dark" ? "light" : "dark";
    if (target === systemScheme) {
      setMode("system");
    } else {
      setMode(target);
    }
  }, [resolvedScheme, systemScheme, setMode]);

  const setMotionEnabled = React.useCallback((enabled: boolean) => {
    setMotionState(enabled);
    try {
      localStorage.setItem(MOTION_STORAGE_KEY, enabled ? "1" : "0");
    } catch {
      // ignore
    }
  }, []);

  const value = React.useMemo(
    () => ({
      mode,
      systemScheme,
      resolvedScheme,
      setMode,
      toggleQuick,
      motionEnabled,
      setMotionEnabled,
    }),
    [mode, systemScheme, resolvedScheme, setMode, toggleQuick, motionEnabled, setMotionEnabled],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = React.useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used within ThemeProvider");
  return ctx;
}
