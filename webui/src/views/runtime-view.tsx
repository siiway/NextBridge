import { useCallback, useEffect, useMemo, useState } from "react";
import { PlusIcon } from "lucide-react";
import { PageHeader } from "@/components/common/PageHeader";
import { DocsLinkButton } from "@/components/config-help";
import { DriverEditorSheet } from "@/components/driver-editor-sheet";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAppData } from "@/context/app-data-context";
import { useI18n } from "@/context/i18n-context";
import type { ConfigFormat, RuntimeTab } from "@/lib/types";
import { recordsFor } from "@/pages/runtime/records";
import { useRuntimeActions, type RowActions } from "@/pages/runtime/runtime-actions";
import { RuntimeDetail } from "@/pages/runtime/runtime-detail";
import { RuntimeList } from "@/pages/runtime/runtime-list";

interface RuntimeProps {
  focusDriverId: string;
  initialAddDriver: boolean;
  onClearTriggers: () => void;
  activeTab?: RuntimeTab;
  onTabChange?: (next: RuntimeTab) => void;
}

interface EditorSession {
  isNew: boolean;
  platform: string;
  instanceId: string;
  initialConfig: Record<string, unknown>;
  configFormat: ConfigFormat;
  configSha: string | null;
}

export function RuntimeView({
  focusDriverId,
  initialAddDriver,
  onClearTriggers,
  activeTab,
  onTabChange,
}: RuntimeProps) {
  const { t } = useI18n();
  const { data, refreshAll, loadingData } = useAppData();
  const ready = !!data.summary || data.platforms.length > 0;
  const { run, pending, confirmation } = useRuntimeActions();
  const [localTab, setLocalTab] = useState<RuntimeTab>("drivers");
  const tab = activeTab ?? localTab;
  const switchTab = onTabChange ?? setLocalTab;
  const [detailId, setDetailId] = useState("");
  const [session, setSession] = useState<EditorSession | null>(null);
  const records = useMemo(() => recordsFor(data, tab), [data, tab]);
  const detail = records.find((record) => record.id === detailId);

  // The optimistic concurrency token must describe the draft at opening, not a later refresh.
  const openEditor = useCallback(
    (id = "") => {
      const platform = id ? data.drivers[id]?.platform : (data.platforms[0]?.platform ?? "qq");
      if (!platform) return;
      const instances = data.config[platform] as Record<string, Record<string, unknown>> | undefined;
      if (tab !== "drivers") switchTab("drivers");
      setDetailId("");
      setSession({
        isNew: !id,
        instanceId: id,
        platform,
        initialConfig: id ? (instances?.[id] ?? {}) : {},
        configSha: data.configSha,
        configFormat: data.configFormat,
      });
    },
    [tab, switchTab, data],
  );

  useEffect(() => {
    if (!ready || (!focusDriverId && !initialAddDriver)) return;
    openEditor(focusDriverId);
    onClearTriggers();
  }, [ready, focusDriverId, initialAddDriver, openEditor, onClearTriggers]);

  const actions: RowActions = { run, pending, inspect: (row) => setDetailId(row.id), edit: openEditor };
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <PageHeader
        title={t("navRuntime")}
        description={t("runtimeDesc")}
        actions={
          <>
            <DocsLinkButton slug={tab === "drivers" ? "drivers/" : "plugins"} />
            {ready && tab === "drivers" && (
              <Button onClick={() => openEditor()}>
                <PlusIcon data-icon="inline-start" />
                {t("addDriver")}
              </Button>
            )}
          </>
        }
      />
      {ready ? (
        <RuntimeList
          tab={tab}
          records={records}
          actions={actions}
          counts={{
            drivers: Object.keys(data.drivers).length,
            plugins: Object.keys(data.plugins).length,
          }}
          onCreate={() => openEditor()}
          onTabChange={switchTab}
        />
      ) : loadingData ? (
        <Skeleton role="status" aria-label={t("loading")} className="h-56 w-full" />
      ) : (
        <Button className="self-start" variant="outline" onClick={() => void refreshAll()}>
          {t("refresh")}
        </Button>
      )}
      {detail && <RuntimeDetail row={detail} actions={actions} close={() => setDetailId("")} />}
      {session && (
        <DriverEditorSheet
          {...session}
          open
          platforms={data.platforms}
          onOpenChange={(open) => !open && setSession(null)}
          onSaved={refreshAll}
        />
      )}
      {confirmation}
    </div>
  );
}
