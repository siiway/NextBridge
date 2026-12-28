export interface WallpaperItem {
  id: string;
  url: string;
  label: string;
  builtin?: boolean;
  source?: "builtin" | "upload" | "url";
}

export interface AuthWallpapersConfig {
  items: WallpaperItem[];
  rotationEnabled: boolean;
  intervalSeconds: number;
  order: "sequential" | "random";
  blurStrength: number;
}

export type OverlayPosition =
  "top-left" | "top-center" | "top-right" | "bottom-left" | "bottom-center" | "bottom-right";

export interface DetailSection {
  id: string;
  title: string;
  kind: "kv_grid" | "progress_bars" | "badge_list" | "table" | "alert";
  data: unknown;
}
