import { createContext, useContext, useState, type ReactNode } from "react";
import { BRIDGE_WALLPAPER, DEFAULT_AUTH_WALLPAPERS, DEFAULT_WALLPAPER_ITEM } from "@/config";
import type { AuthWallpapersConfig, WallpaperItem } from "@/types";
import { useI18n } from "./i18n-context";

const storageKey = "nb-wallpapers";

interface AppSettings {
  wallpapers: AuthWallpapersConfig;
  updateWallpapers: (value: AuthWallpapersConfig) => void;
  resetWallpapers: () => void;
}
const SettingsContext = createContext<AppSettings | null>(null);

export function validWallpaperUrl(value: string) {
  try {
    const url = new URL(value, location.origin);
    if (url.username || url.password) return false;
    return value.startsWith("/") ? url.origin === location.origin : /^https:\/\//i.test(value);
  } catch {
    return false;
  }
}

function loadSettings(): AuthWallpapersConfig {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) || "null") as AuthWallpapersConfig | null;
    if (!value || !Array.isArray(value.items)) return DEFAULT_AUTH_WALLPAPERS;
    const items: WallpaperItem[] = [];
    for (const item of value.items.slice(0, 20)) {
      // Resolve built-ins at runtime so a new Vite asset hash never breaks saved preferences.
      if (item.id === "default") items.push(DEFAULT_WALLPAPER_ITEM);
      else if (item.id === "bridge") items.push(BRIDGE_WALLPAPER);
      else if (
        typeof item.label === "string" &&
        typeof item.url === "string" &&
        (validWallpaperUrl(item.url) || /^data:image\/(jpeg|png|webp|avif|gif);base64,/.test(item.url))
      )
        items.push(item);
    }
    if (!items.length) return DEFAULT_AUTH_WALLPAPERS;
    return {
      items,
      rotationEnabled: value.rotationEnabled === true,
      order: value.order === "random" ? "random" : "sequential",
      blurStrength: Number.isFinite(value.blurStrength) ? value.blurStrength : 24,
      intervalSeconds: Number.isFinite(value.intervalSeconds) ? value.intervalSeconds : 8,
    };
  } catch {
    return DEFAULT_AUTH_WALLPAPERS;
  }
}

export function AppSettingsProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [wallpapers, setWallpapers] = useState(loadSettings);
  function updateWallpapers(next: AuthWallpapersConfig) {
    try {
      if (next === DEFAULT_AUTH_WALLPAPERS) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      throw new Error(t("wp.storageWarn"));
    }
    setWallpapers(next);
  }
  const resetWallpapers = () => updateWallpapers(DEFAULT_AUTH_WALLPAPERS);
  return (
    <SettingsContext.Provider value={{ wallpapers, updateWallpapers, resetWallpapers }}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useAppSettings() {
  const value = useContext(SettingsContext);
  if (!value) throw new Error("AppSettingsProvider missing");
  return value;
}
