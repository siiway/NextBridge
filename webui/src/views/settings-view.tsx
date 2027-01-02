import { useEffect, useState } from "react";
import { PageHeader } from "@/components/common/PageHeader";
import { DocsLinkButton } from "@/components/config-help";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useI18n } from "@/context/i18n-context";
import { useUnsavedChanges } from "@/context/unsaved-changes";
import { AppearanceSettings } from "@/pages/settings/AppearanceSettings";
import { GlobalSettings } from "@/pages/settings/GlobalSettings";
import { HotSettings } from "@/pages/settings/HotSettings";
import { RawRulesSettings } from "@/pages/settings/RawRulesSettings";
import { RawSettings } from "@/pages/settings/RawSettings";
import { useConfiguration } from "@/pages/settings/useConfiguration";

export function SettingsView() {
  const { t } = useI18n();
  const [tab, setTab] = useState("appearance");
  const [resetToken, setResetToken] = useState(0);
  const configuration = useConfiguration();
  const { hot, global, raw, rulesRaw, pending } = configuration;
  const unsaved = useUnsavedChanges();

  const saveCurrent = async () => {
    if (tab === "hot") return hot.save();
    if (tab === "global") return global.save();
    if (tab === "raw") return raw.save();
    if (tab === "rules") return rulesRaw.save();
    return true;
  };

  const resetCurrent = () => {
    if (tab === "hot") hot.reset();
    else if (tab === "global") {
      global.reset();
      setResetToken((value) => value + 1);
    } else if (tab === "raw") raw.reset();
    else if (tab === "rules") rulesRaw.reset();
  };

  useEffect(() => {
    unsaved.register({
      isDirty: () => configuration.dirty,
      save: saveCurrent,
      discard: resetCurrent,
    });
    return () => unsaved.register(null);
  });

  function selectTab(next: string) {
    if (next === tab) return;
    const go = () => {
      setTab(next);
      // Raw secrets must not be requested on mount, prefetch or keyboard focus.
      if (next === "raw" && !raw.file) void raw.load();
      if (next === "rules" && !rulesRaw.file) void rulesRaw.load();
    };
    if (!configuration.dirty) {
      go();
      return;
    }
    unsaved.confirm(go);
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
          <TabsTrigger value="global" disabled={Boolean(pending) && pending !== "global"}>
            {t("tabGlobalConfig")}
          </TabsTrigger>
          <TabsTrigger value="raw" disabled={pending === "hot" || pending === "global"}>
            {t("tabRawConfig")}
          </TabsTrigger>
          <TabsTrigger value="rules" disabled={pending === "hot" || pending === "global"}>
            {t("tabRulesConfig")}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="appearance" className="flex min-w-0 flex-col gap-4">
          <AppearanceSettings />
        </TabsContent>
        <TabsContent value="hot" className="min-w-0">
          <HotSettings hot={hot} />
        </TabsContent>
        <TabsContent value="global" className="min-w-0">
          <GlobalSettings global={global} resetToken={String(resetToken)} />
        </TabsContent>
        <TabsContent value="raw" className="min-w-0">
          <RawSettings raw={raw} />
        </TabsContent>
        <TabsContent value="rules" className="min-w-0">
          <RawRulesSettings rules={rulesRaw} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
