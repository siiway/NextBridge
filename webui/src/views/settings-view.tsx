import { useState } from "react";
import { PageHeader } from "@/components/common/PageHeader";
import { DocsLinkButton } from "@/components/config-help";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useI18n } from "@/context/i18n-context";
import { AppearanceSettings } from "@/pages/settings/AppearanceSettings";
import { HotSettings } from "@/pages/settings/HotSettings";
import { RawSettings } from "@/pages/settings/RawSettings";
import { useConfiguration } from "@/pages/settings/useConfiguration";

export function SettingsView() {
  const { t } = useI18n();
  const [tab, setTab] = useState("appearance");
  const { hot, raw, pending } = useConfiguration();

  function selectTab(next: string) {
    setTab(next);
    // Raw secrets must not be requested on mount, prefetch or keyboard focus.
    if (next === "raw" && !raw.file) void raw.load();
  }

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <PageHeader
        title={t("navSettings")}
        description={t("settingsDesc")}
        actions={<DocsLinkButton slug="configuration" size="sm" />}
      />
      <Tabs value={tab} onValueChange={selectTab} activationMode="manual" className="min-w-0 gap-4">
        <TabsList aria-label={t("navSettings")} className="max-sm:w-full">
          <TabsTrigger value="appearance">{t("tabAppearance")}</TabsTrigger>
          <TabsTrigger value="hot" disabled={Boolean(pending) && pending !== "hot"}>
            {t("tabHotConfig")}
          </TabsTrigger>
          <TabsTrigger value="raw" disabled={pending === "hot"}>
            {t("tabRawConfig")}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="appearance" className="flex min-w-0 flex-col gap-4">
          <AppearanceSettings />
        </TabsContent>
        <TabsContent value="hot" className="min-w-0">
          <HotSettings hot={hot} />
        </TabsContent>
        <TabsContent value="raw" className="min-w-0">
          <RawSettings raw={raw} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
