import type { CSSProperties, ReactNode } from "react";
import wallpaper from "@/assets/bridge.svg";
import { useI18n } from "@/context/i18n-context";
import { LanguagesIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme-toggle";

const LTR_BLUR_LAYERS = [
  { factor: 0.25, mask: "linear-gradient(to right, transparent 40%, black 61%)" },
  { factor: 0.60, mask: "linear-gradient(to right, transparent 53%, black 72%)" },
  { factor: 1, mask: "linear-gradient(to right, transparent 62%, black 85%)" },
] as const;

// A single local illustration replaces the template’s rotating demo wallpapers.
export function AuthStage({ children }: { children: ReactNode }) {
  const { t, toggleLang } = useI18n();
  return (
    <div data-auth-stage="" className="relative flex min-h-svh w-full overflow-hidden">
      <div aria-hidden="true" className="absolute inset-y-0 left-0 w-full lg:w-[64%]">
        <img alt="" src={wallpaper} className="absolute size-full object-cover" />
        {LTR_BLUR_LAYERS.map(({ factor, mask }) => {
          const style: CSSProperties = { filter: `blur(${16 * factor}px)`, maskImage: mask };
          return <img key={factor} alt="" src={wallpaper} style={style} className="absolute hidden size-full object-cover lg:block" />;
        })}
      </div>
      <div aria-hidden="true" className="app-auth-veil pointer-events-none absolute inset-0" />
      <div className="relative flex w-full flex-col lg:ml-auto lg:w-1/2">
        <div className="flex items-center justify-end gap-1 p-4 lg:p-6">
          <Button variant="ghost" onClick={toggleLang}>
            <LanguagesIcon data-icon="inline-start" />
            {t("switchLang")}
          </Button>
          <ThemeToggle />
        </div>
        <main className="flex flex-1 items-center justify-center px-6 pb-[12svh] lg:px-10">
          <div className="app-auth-enter flex w-full max-w-[360px] flex-col gap-7">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
