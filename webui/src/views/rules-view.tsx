import * as React from "react";
import { FlaskConicalIcon, PlusIcon } from "lucide-react";
import { toast } from "sonner";
import { DocsLinkButton } from "@/components/config-help";
import { PageHeader } from "@/components/common/PageHeader";
import { RuleEditorSheet } from "@/components/rule-editor-sheet";
import { RuleSimulatorSheet } from "@/components/rule-simulator-sheet";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useAppData } from "@/context/app-data-context";
import { useI18n } from "@/context/i18n-context";
import { api } from "@/lib/api";
import type { RuleObject } from "@/lib/types";
import { RuleList, type RuleAction } from "@/pages/rules/rule-list";
import { RuleDetails } from "@/pages/rules/rule-details";

type Panel =
  | { kind: "details" | "delete"; rule: RuleObject }
  | { kind: "editor"; rule: RuleObject | null; isNew: boolean }
  | { kind: "simulator" };

export function RulesView({
  focusRuleId,
  initialNewRule,
  initialOpenSim,
  onClearTriggers,
}: {
  focusRuleId: string;
  initialNewRule: boolean;
  initialOpenSim: boolean;
  onClearTriggers: () => void;
}) {
  const { t } = useI18n();
  const { data, refreshAll } = useAppData();
  const [panel, setPanel] = React.useState<Panel | null>(null);
  const close = () => setPanel(null);
  const create = () => setPanel({ kind: "editor", rule: null, isNew: true });

  React.useEffect(() => {
    if (focusRuleId) {
      const rule = data.rules.find((item) => item.id === focusRuleId);
      if (rule) setPanel({ kind: "editor", rule, isNew: false });
    } else if (initialNewRule) {
      create();
    } else if (initialOpenSim) {
      setPanel({ kind: "simulator" });
    } else return;
    onClearTriggers();
  }, [data.rules, focusRuleId, initialNewRule, initialOpenSim, onClearTriggers]);

  function act(action: RuleAction, rule: RuleObject) {
    if (action === "duplicate") {
      const copy = { ...structuredClone(rule), id: rule.id ? `${rule.id}_copy` : "" };
      setPanel({ kind: "editor", rule: copy, isNew: true });
    } else if (action === "edit") {
      setPanel({ kind: "editor", rule, isNew: false });
    } else {
      setPanel({ kind: action, rule });
    }
  }

  const deleteTarget = panel?.kind === "delete" ? panel.rule : null;
  async function confirmDelete() {
    if (!deleteTarget?.id) return;
    const id = String(deleteTarget.id);
    close();
    try {
      await api.deleteRule(id, { expectedSha: data.rulesSha });
      toast.success(`${t("delete")}: ${id}`);
      await refreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("actionFailed"));
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <PageHeader
        title={t("navRules")}
        description={t("rulesDesc")}
        actions={
          <>
            <DocsLinkButton slug="rules" />
            <Button variant="outline" onClick={() => setPanel({ kind: "simulator" })}>
              <FlaskConicalIcon data-icon="inline-start" />
              {t("simulatorBtn")}
            </Button>
            <Button onClick={create}>
              <PlusIcon data-icon="inline-start" />
              {t("newRule")}
            </Button>
          </>
        }
      />
      <RuleList onAction={act} onCreate={create} />
      <RuleDetails
        rule={panel?.kind === "details" ? panel.rule : null}
        onClose={close}
        onEdit={(rule) => act("edit", rule)}
      />
      <RuleEditorSheet
        open={panel?.kind === "editor"}
        isNew={panel?.kind === "editor" && panel.isNew}
        rule={panel?.kind === "editor" ? panel.rule : null}
        rulesSha={data.rulesSha}
        rulesFormat={data.rulesFormat}
        drivers={data.drivers}
        platforms={data.platforms}
        onOpenChange={(open) => !open && close()}
        onSaved={refreshAll}
      />

      <RuleSimulatorSheet
        open={panel?.kind === "simulator"}
        drivers={data.drivers}
        platforms={data.platforms}
        rules={data.rules}
        onOpenChange={(open) => !open && close()}
      />

      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) close();
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteRuleTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("deleteRuleBody")}
              {deleteTarget?.id ? (
                <span className="mt-2 block break-all font-mono text-xs text-foreground">
                  {deleteTarget.id}
                </span>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void confirmDelete()}>
              {t("confirmDelete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
