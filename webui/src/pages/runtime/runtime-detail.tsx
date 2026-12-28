import { PencilIcon, RefreshCwIcon, RotateCwIcon } from "lucide-react";
import { DetailSections } from "@/components/common/DetailSections";
import { DocsLinkButton } from "@/components/config-help";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { useAppData } from "@/context/app-data-context";
import { useI18n } from "@/context/i18n-context";
import { getPlatformDoc } from "@/lib/docs-catalog";
import type { DetailSection } from "@/types";
import { originOf, statusLabel, statusOf, type RuntimeRecord } from "./records";
import type { RowActions } from "./runtime-actions";
import { PluginToggle, RecordBadge } from "./runtime-table";

export function RuntimeDetail({
  row,
  actions,
  close,
}: {
  row: RuntimeRecord;
  actions: RowActions;
  close: () => void;
}) {
  const { t, lang } = useI18n();
  const { data } = useAppData();
  const { pending, edit, run } = actions;
  const { id, kind, status } = row;
  const current = pending?.id === id && pending.kind === kind ? pending.action : null;
  const sections: DetailSection[] = [];
  if (status.error) {
    sections.push({
      id: "error",
      kind: "alert",
      title: t("errorDetails"),
      data: { variant: "destructive", title: t("errorDetails"), message: status.error },
    });
  }
  if (kind === "drivers") {
    const traffic = data.summary?.metrics.by_instance[id];
    sections.push({
      id: "health",
      kind: "kv_grid",
      title: t("driverHealthTitle"),
      data: {
        [t("colPlatform")]: row.platform?.[lang === "zh" ? "name_zh" : "name_en"] ?? status.platform,
        [t("colState")]: status.state,
        [t("colHealth")]: statusLabel(status.health, t),
        [t("restarts")]: status.restart_count,
      },
    });
    if (traffic) {
      sections.push({
        id: "traffic",
        kind: "kv_grid",
        title: t("statThroughput"),
        data: { [t("statRecv")]: traffic.recv, [t("statSent")]: traffic.sent },
      });
    }
    if (row.platform?.capabilities.length) {
      sections.push({
        id: "capabilities",
        kind: "badge_list",
        title: lang === "zh" ? "平台能力" : "Capabilities",
        data: row.platform.capabilities,
      });
    }
  } else {
    sections.push(
      {
        id: "plugin",
        kind: "kv_grid",
        title: t("pluginsSectionTitle"),
        data: {
          [t("version")]: `v${status.version}`,
          [t("sourceLabel")]: status.source,
          [t("colState")]: status.state,
          [t("colHealth")]: statusLabel(statusOf(row), t),
        },
      },
      {
        id: "info",
        kind: "alert",
        title: t("pluginInfoTitle"),
        data: { title: t("pluginInfoTitle"), message: t("pluginInfoDesc"), variant: "info" },
      },
    );
  }

  return (
    <Sheet open onOpenChange={(open) => !open && close()}>
      <SheetContent size="lg" className="[overflow-wrap:anywhere]">
        <SheetHeader className="gap-2 pr-12">
          <SheetTitle>{id}</SheetTitle>
          <SheetDescription className="flex flex-wrap items-center gap-2">
            {originOf(row)} <RecordBadge row={row} />
          </SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-2">
          <DetailSections sections={sections} />
        </div>
        <SheetFooter className="flex-row flex-wrap items-center justify-end border-t pb-[max(1rem,env(safe-area-inset-bottom))]">
          <DocsLinkButton
            className="mr-auto"
            slug={
              kind === "drivers" ? (getPlatformDoc(status.platform)?.docSlug ?? "drivers/") : "plugins"
            }
          />
          {kind === "plugins" ? (
            <label className="flex min-h-10 items-center gap-3 px-2">
              <PluginToggle row={row} actions={actions} />
              {t(status.state === "ENABLED" ? "stateEnabled" : "stateDisabled")}
            </label>
          ) : (
            <Button
              variant="outline"
              disabled={!!pending}
              onClick={() => run({ kind, id, action: "reload" })}
            >
              {current === "reload" ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <RefreshCwIcon data-icon="inline-start" />
              )}
              {t("reload")}
            </Button>
          )}
          <Button
            variant="outline"
            disabled={!!pending}
            onClick={() => run({ kind, id, action: "restart" })}
          >
            {current === "restart" ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <RotateCwIcon data-icon="inline-start" />
            )}
            {t("quickRestart")}
          </Button>
          {kind === "drivers" && (
            <Button disabled={!!current} onClick={() => edit(id)}>
              <PencilIcon data-icon="inline-start" />
              {t("editConfig")}
            </Button>
          )}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
