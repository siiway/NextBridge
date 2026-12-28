import type { ReactNode } from "react";
import { BrandLogo } from "@/components/brand-logo";
import { Toaster } from "@/components/ui/sonner";
import { LanguageToggle } from "@/components/language-toggle";
import { ThemeToggle } from "@/components/theme-toggle";
import { WallpaperBackdrop } from "@/components/layout/WallpaperBackdrop";
import { useAppSettings } from "@/context/app-settings";
import { useI18n } from "@/context/i18n-context";

export function AuthStage({ children }: { children: ReactNode }) {
  const { wallpapers } = useAppSettings();
  const { t } = useI18n();

  return (
    <div data-auth-stage="" className="relative flex min-h-svh w-full overflow-hidden">
      {/* Full-bleed wallpaper with progressive Gaussian blur (desktop: L->R, mobile: radial) */}
      <WallpaperBackdrop
        config={wallpapers}
        interactive
        blurMode="responsive"
        className="absolute inset-0 size-full"
      />

      {/* Seamless diffusion veil reaching solid background before the input area */}
      <div aria-hidden="true" className="app-auth-veil pointer-events-none absolute inset-0" />

      {/* Floating top-right language & theme controls */}
      <div className="absolute top-5 right-5 z-20 flex items-center gap-1 lg:top-6 lg:right-6">
        <LanguageToggle />
        <ThemeToggle />
      </div>

      {/* Right-aligned top-anchored form area */}
      <div className="relative z-10 flex min-h-svh w-full flex-col pointer-events-none lg:ml-auto lg:w-1/2">
        <main className="flex flex-1 items-start justify-center px-6 pt-[max(5rem,10svh)] pb-20 lg:px-10">
          <div className="pointer-events-auto app-auth-enter flex w-full max-w-[360px] flex-col gap-6">
            <div className="flex flex-col items-center gap-2.5 text-center">
              <div className="flex size-11 items-center justify-center rounded-2xl bg-card shadow-sm ring-1 ring-border">
                <BrandLogo className="size-8" />
              </div>
              <span className="text-base font-semibold tracking-tight">{t("appName")}</span>
            </div>
            {children}
          </div>
        </main>
      </div>

      <Toaster position="top-center" closeButton richColors />
    </div>
  );
}
