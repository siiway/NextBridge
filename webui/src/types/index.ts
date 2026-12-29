export interface WallpaperItem {
  id: string;
  url: string;
  label: string;
  builtin?: boolean;
  asset?: string;
  source?: "builtin" | "upload" | "url";
}

export interface AuthWallpapersConfig {
  items: WallpaperItem[];
  rotationEnabled: boolean;
  intervalSeconds: number;
  order: "sequential" | "random";
  blurStrength: number;
}

export type PublishedWallpaper =
  | { source: "builtin"; builtin: "bridge" | "template" }
  | { source: "url"; url: string; label?: string }
  | { source: "upload"; asset: string; label?: string };

export type WallpaperPayload = Omit<AuthWallpapersConfig, "items"> & {
  items: (PublishedWallpaper | { source: "upload"; data: string; label: string })[];
};

export interface WallpaperSnapshot {
  revision: string;
  config: (Omit<AuthWallpapersConfig, "items"> & { items: PublishedWallpaper[] }) | null;
}

export type OverlayPosition =
  "top-left" | "top-center" | "top-right" | "bottom-left" | "bottom-center" | "bottom-right";

export interface DetailSection {
  id: string;
  title: string;
  kind: "kv_grid" | "progress_bars" | "badge_list" | "table" | "alert";
  data: unknown;
}
