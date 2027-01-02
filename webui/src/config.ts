import templateWallpaper from "@/assets/default-auth.jpg";
import bridge from "@/assets/bridge.svg";
import type { AuthWallpapersConfig, WallpaperItem } from "@/types";

export const REPO_URL = "https://github.com/siiway/NextBridge";

export const DEFAULT_WALLPAPER_ITEM: WallpaperItem = {
  id: "bridge",
  url: bridge,
  label: "NextBridge",
  source: "builtin",
  builtin: true,
};

export const TEMPLATE_WALLPAPER: WallpaperItem = {
  id: "template",
  url: templateWallpaper,
  label: "Shadcn",
  builtin: true,
  source: "builtin",
};

export const DEFAULT_AUTH_WALLPAPERS: AuthWallpapersConfig = {
  items: [DEFAULT_WALLPAPER_ITEM],
  rotationEnabled: true,
  intervalSeconds: 8,
  order: "sequential",
  blurStrength: 14,
};
