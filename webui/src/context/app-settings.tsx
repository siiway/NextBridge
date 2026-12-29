import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { DEFAULT_AUTH_WALLPAPERS, DEFAULT_WALLPAPER_ITEM, TEMPLATE_WALLPAPER } from "@/config";
import { api, API_BASE } from "@/lib/api";
import type { AuthWallpapersConfig, WallpaperItem, WallpaperPayload, WallpaperSnapshot } from "@/types";
import { useAuth } from "./auth";

interface AppSettings {
  wallpapers: AuthWallpapersConfig;
  status: "loading" | "ready" | "error";
  reloadWallpapers: () => void;
  saveWallpapers: (value: AuthWallpapersConfig | null) => Promise<void>;
}

const SettingsContext = createContext<AppSettings | null>(null);

export function validWallpaperUrl(value: string) {
  try {
    if (value.startsWith("//") || value.includes("\\") || value.length > 4096) return false;
    const url = new URL(value, location.origin);
    if (url.username || url.password) return false;
    return value.startsWith("/") ? url.origin === location.origin : /^https:\/\//i.test(value);
  } catch {
    return false;
  }
}

function unpack({ config }: WallpaperSnapshot): AuthWallpapersConfig {
  if (!config) return DEFAULT_AUTH_WALLPAPERS;
  const items = config.items.map((item, index): WallpaperItem => {
    if (item.source === "builtin") {
      return item.builtin === "bridge" ? DEFAULT_WALLPAPER_ITEM : TEMPLATE_WALLPAPER;
    }
    const id = `${item.source}-${index}`;
    const label = item.label ?? "";
    if (item.source === "url") return { id, label, source: item.source, url: item.url };
    return {
      id,
      label,
      source: item.source,
      asset: item.asset,
      url: `${API_BASE}/wallpapers/${encodeURIComponent(item.asset)}`,
    };
  });
  return { ...config, items };
}

function pack(config: AuthWallpapersConfig): WallpaperPayload {
  return {
    ...config,
    items: config.items.map((item) => {
      if (item.builtin)
        return { source: "builtin", builtin: item.id === "bridge" ? "bridge" : "template" };
      if (item.source === "upload") {
        return item.asset
          ? { source: "upload", label: item.label, asset: item.asset }
          : { source: "upload", label: item.label, data: item.url };
      }
      return { source: "url", label: item.label, url: item.url };
    }),
  };
}

// Never publish a browser-only wallpaper implicitly: its audience was one user.
export function readLegacyWallpapers(): AuthWallpapersConfig | null {
  try {
    const value = JSON.parse(
      localStorage.getItem("nb-wallpapers") || "null",
    ) as AuthWallpapersConfig | null;
    if (!value || !Array.isArray(value.items)) return null;
    const items: WallpaperItem[] = [];
    for (const item of value.items.slice(0, 20)) {
      if (item.id === "default") items.push(TEMPLATE_WALLPAPER);
      else if (item.id === "bridge") items.push(DEFAULT_WALLPAPER_ITEM);
      else if (typeof item.label === "string" && typeof item.url === "string") {
        if (validWallpaperUrl(item.url))
          items.push({ id: item.id, label: item.label, url: item.url, source: "url" });
        else if (/^data:image\/(jpeg|png|webp|avif|gif);base64,/.test(item.url))
          items.push({ id: item.id, label: item.label, url: item.url, source: "upload" });
      }
    }
    return items.length ? { ...value, items } : null;
  } catch {
    return null;
  }
}

export function AppSettingsProvider({ children }: { children: ReactNode }) {
  const { user, checking } = useAuth();
  const [wallpapers, setWallpapers] = useState(DEFAULT_AUTH_WALLPAPERS);
  const [revision, setRevision] = useState("");
  const [status, setStatus] = useState<AppSettings["status"]>("loading");
  const [retry, setRetry] = useState(0);

  function apply(snapshot: WallpaperSnapshot) {
    setWallpapers(unpack(snapshot));
    setRevision(snapshot.revision);
    setStatus("ready");
  }

  useEffect(() => {
    if (checking) return;
    let active = true;
    setStatus("loading");
    api
      .getWallpapers(Boolean(user))
      .then((snapshot) => {
        if (active) apply(snapshot);
      })
      .catch(() => {
        if (!active) return;
        setStatus("error");
        setWallpapers(DEFAULT_AUTH_WALLPAPERS);
      });
    return () => {
      active = false;
    };
  }, [checking, user, retry]);

  async function saveWallpapers(config: AuthWallpapersConfig | null) {
    if (!user || status !== "ready") throw new Error("Settings not loaded");
    const result = await api.saveWallpapers(config && pack(config), revision);
    apply(result);
  }

  return (
    <SettingsContext.Provider
      value={{ wallpapers, status, reloadWallpapers: () => setRetry((v) => v + 1), saveWallpapers }}
    >
      {children}
    </SettingsContext.Provider>
  );
}

export function useAppSettings() {
  const value = useContext(SettingsContext);
  if (!value) throw new Error("AppSettingsProvider missing");
  return value;
}
