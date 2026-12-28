import { WallpaperSettingsPanel } from "@/components/layout/WallpaperSettingsPanel";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Combobox } from "@/components/ui/combobox";
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { useI18n } from "@/context/i18n-context";
import { useTheme } from "@/context/theme-context";

export function AppearanceSettings() {
  const { lang, setLang, t } = useI18n();
  const { mode, systemScheme, setMode, motionEnabled, setMotionEnabled } = useTheme();
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>{t("appearanceTitle")}</CardTitle>
          <CardDescription>{t("appearanceDesc")}</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="sys-theme">{t("themeLabel")}</FieldLabel>
                <Combobox
                  id="sys-theme"
                  searchable={false}
                  value={mode}
                  onValueChange={(value) => {
                    if (value === "system" || value === "light" || value === "dark") setMode(value);
                  }}
                  options={[
                    { value: "system", label: t("themeSystem") },
                    { value: "light", label: t("themeLight") },
                    { value: "dark", label: t("themeDark") },
                  ]}
                />
                <FieldDescription>
                  {t("themeSystem")} ({t(systemScheme === "dark" ? "currentlyDark" : "currentlyLight")})
                </FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor="sys-locale">{t("langLabel")}</FieldLabel>
                <Combobox
                  id="sys-locale"
                  searchable={false}
                  value={lang}
                  onValueChange={(value) => {
                    if (value === "zh" || value === "en") setLang(value);
                  }}
                  options={[
                    { value: "zh", label: "简体中文" },
                    { value: "en", label: "English" },
                  ]}
                />
              </Field>
            </div>
            <Field orientation="horizontal" className="justify-between rounded-lg border p-3">
              <FieldContent>
                <FieldLabel htmlFor="nb-motion-switch">{t("motionLabel")}</FieldLabel>
                <FieldDescription id="motion-desc">{t("motionDesc")}</FieldDescription>
              </FieldContent>
              <Switch
                id="nb-motion-switch"
                aria-describedby="motion-desc"
                className="self-center"
                checked={motionEnabled}
                onCheckedChange={setMotionEnabled}
              />
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>
      <WallpaperSettingsPanel />
    </>
  );
}
