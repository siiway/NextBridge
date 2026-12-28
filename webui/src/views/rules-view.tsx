import * as React from "react";
import {
  ArrowLeftRightIcon,
  ArrowRightIcon,
  CopyIcon,
  FlaskConicalIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  Trash2Icon,
} from "lucide-react";
import { toast } from "sonner";
import { DocsLinkButton, PlatformTag } from "@/components/config-help";
import { PlatformIcon } from "@/components/platform-icon";
import { RuleEditorSheet } from "@/components/rule-editor-sheet";
import { RuleSimulatorSheet } from "@/components/rule-simulator-sheet";
import { SmartCombobox, type SmartComboOption } from "@/components/smart-combobox";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useAppData } from "@/context/app-data-context";
import { useI18n } from "@/context/i18n-context";
import { api } from "@/lib/api";
import type { RuleObject } from "@/lib/types";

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

  const [filterType, setFilterType] = React.useState<"all" | "connect" | "forward">("all");
  const [filterInstance, setFilterInstance] = React.useState("");
  const [search, setSearch] = React.useState("");
  const [editorOpen, setEditorOpen] = React.useState(false);
  const [editorIsNew, setEditorIsNew] = React.useState(true);
  const [editingRule, setEditingRule] = React.useState<RuleObject | null>(null);
  const [simOpen, setSimOpen] = React.useState(false);
  const [deleteTarget, setDeleteTarget] = React.useState<RuleObject | null>(null);

  React.useEffect(() => {
    if (focusRuleId) {
      const target = data.rules.find((r) => String(r.id || "") === focusRuleId);
      if (target) {
        setEditingRule(target);
        setEditorIsNew(false);
        setEditorOpen(true);
      }
      onClearTriggers();
    } else if (initialNewRule) {
      setEditingRule(null);
      setEditorIsNew(true);
      setEditorOpen(true);
      onClearTriggers();
    } else if (initialOpenSim) {
      setSimOpen(true);
      onClearTriggers();
    }
  }, [focusRuleId, initialNewRule, initialOpenSim, data.rules, onClearTriggers]);

  const instanceOptions = React.useMemo<SmartComboOption[]>(() => {
    const ids = new Set<string>(Object.keys(data.drivers));
    for (const r of data.rules) {
      const bucket =
        r.type === "connect"
          ? r.channels
          : { ...(r.from || {}), ...(r.to || {}) };
      for (const k of Object.keys(bucket || {})) ids.add(k);
    }
    return [
      { value: "", label: t("allInstances") },
      ...Array.from(ids).map((id) => ({
        value: id,
        label: id,
        description: data.drivers[id]?.platform,
        icon: data.drivers[id]?.platform ? (
          <PlatformIcon platform={data.drivers[id].platform} className="size-4" />
        ) : undefined,
      })),
    ];
  }, [data.drivers, data.rules, t]);

  const byRule = data.summary?.metrics.by_rule ?? {};
  const q = search.trim().toLowerCase();

  const filtered = data.rules.filter((r) => {
    const rType = r.type === "connect" ? "connect" : "forward";
    if (filterType !== "all" && rType !== filterType) return false;
    if (filterInstance) {
      const allKeys =
        rType === "connect"
          ? Object.keys(r.channels || {})
          : [...Object.keys(r.from || {}), ...Object.keys(r.to || {})];
      if (!allKeys.includes(filterInstance)) return false;
    }
    if (!q) return true;
    return JSON.stringify(r).toLowerCase().includes(q);
  });

  async function confirmDelete() {
    if (!deleteTarget?.id) return;
    const id = String(deleteTarget.id);
    setDeleteTarget(null);
    try {
      await api.deleteRule(id, { expectedSha: data.rulesSha });
      toast.success(`${t("delete")}: ${id}`);
      await refreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("actionFailed"));
    }
  }

  function renderChannelBadges(map?: Record<string, Record<string, unknown>>) {
    if (!map) return null;
    return Object.entries(map).map(([instId, ch]) => {
      const plat = data.drivers[instId]?.platform || "";
      const addr = Object.entries(ch || {})
        .filter(([k]) => k !== "msg")
        .map(([k, v]) => `${k}=${String(v)}`)
        .join(", ");
      return (
        <Badge
          key={instId}
          variant="outline"
          className="h-auto max-w-full gap-1.5 rounded-md bg-muted/40 px-2 py-1 font-normal"
          title={addr}
        >
          <PlatformTag platform={plat} className="px-1 py-0 text-[10px]" />
          <span className="max-w-40 truncate font-mono font-medium">{instId}</span>
          {addr && (
            <span className="truncate font-mono text-muted-foreground">{addr}</span>
          )}
        </Badge>
      );
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">{t("navRules")}</h1>
          <p className="text-sm text-muted-foreground">{t("rulesDesc")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DocsLinkButton slug="rules" />
          <Button variant="outline" onClick={() => setSimOpen(true)}>
            <FlaskConicalIcon data-icon="inline-start" />
            {t("simulatorBtn")}
          </Button>
          <Button
            onClick={() => {
              setEditingRule(null);
              setEditorIsNew(true);
              setEditorOpen(true);
            }}
          >
            <PlusIcon data-icon="inline-start" />
            {t("newRule")}
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <ToggleGroup
          type="single"
          variant="outline"
          spacing={0}
          aria-label={t("ruleTypeLabel")}
          value={filterType}
          onValueChange={(next) => {
            if (next === "all" || next === "connect" || next === "forward") {
              setFilterType(next);
            }
          }}
        >
          <ToggleGroupItem value="all">{t("filterAll")}</ToggleGroupItem>
          <ToggleGroupItem value="connect">{t("typeConnect")}</ToggleGroupItem>
          <ToggleGroupItem value="forward">{t("typeForward")}</ToggleGroupItem>
        </ToggleGroup>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="w-full sm:w-52">
            <SmartCombobox
              options={instanceOptions}
              value={filterInstance}
              showClear
              placeholder={t("filterInstancePlaceholder")}
              emptyText={t("commandEmpty")}
              onValueChange={setFilterInstance}
            />
          </div>
          <InputGroup className="w-full sm:w-64">
            <InputGroupAddon>
              <SearchIcon />
            </InputGroupAddon>
            <InputGroupInput
              aria-label={t("searchRules")}
              placeholder={t("searchRules")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </InputGroup>
        </div>
      </div>

      {filtered.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ArrowLeftRightIcon />
            </EmptyMedia>
            <EmptyTitle>{t("noRules")}</EmptyTitle>
            <EmptyDescription>{t("noRulesDesc")}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button
              onClick={() => {
                setEditingRule(null);
                setEditorIsNew(true);
                setEditorOpen(true);
              }}
            >
              <PlusIcon data-icon="inline-start" />
              {t("newRule")}
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <div className="flex flex-col gap-3">
          {filtered.map((rule, idx) => {
            const id = String(rule.id || "");
            const isConnect = rule.type === "connect";
            const hits = byRule[id] ?? 0;
            const kw = rule.match?.keywords || [];
            const inc = rule.match?.users?.include || [];
            const exc = rule.match?.users?.exclude || [];
            return (
              <Card key={id || idx} size="sm">
                <CardHeader className="max-sm:flex max-sm:flex-col max-sm:gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={isConnect ? "secondary" : "outline"} className="gap-1">
                      {isConnect ? (
                        <ArrowLeftRightIcon data-icon="inline-start" />
                      ) : (
                        <ArrowRightIcon data-icon="inline-start" />
                      )}
                      {isConnect ? t("typeConnect") : t("typeForward")}
                    </Badge>
                    <CardTitle className="font-mono text-sm [overflow-wrap:anywhere]">
                      {id || "(auto)"}
                    </CardTitle>
                    <Badge variant="outline" className="font-mono text-xs tabular-nums">
                      {t("hits")}: {hits.toLocaleString()}
                    </Badge>
                  </div>
                  <CardAction className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setEditingRule(rule);
                        setEditorIsNew(false);
                        setEditorOpen(true);
                      }}
                    >
                      <PencilIcon data-icon="inline-start" />
                      {t("edit")}
                    </Button>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={t("duplicate")}
                          onClick={() => {
                            const copy = JSON.parse(JSON.stringify(rule)) as RuleObject;
                            copy.id = id ? `${id}_copy` : "";
                            setEditingRule(copy);
                            setEditorIsNew(true);
                            setEditorOpen(true);
                          }}
                        >
                          <CopyIcon />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>{t("duplicate")}</TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={t("delete")}
                          className="text-muted-foreground hover:text-destructive"
                          onClick={() => setDeleteTarget(rule)}
                        >
                          <Trash2Icon />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>{t("delete")}</TooltipContent>
                    </Tooltip>
                  </CardAction>
                </CardHeader>

                <CardContent>
                  <div className="flex flex-wrap items-center gap-2">
                    {isConnect ? (
                      renderChannelBadges(rule.channels)
                    ) : (
                      <>
                        {renderChannelBadges(rule.from)}
                        <ArrowRightIcon className="size-4 shrink-0 text-muted-foreground" />
                        {renderChannelBadges(rule.to)}
                      </>
                    )}
                  </div>
                </CardContent>

                {(kw.length > 0 || inc.length > 0 || exc.length > 0) && (
                  <CardFooter className="flex flex-wrap gap-1.5 *:h-auto *:max-w-full *:whitespace-normal *:[overflow-wrap:anywhere]">
                    {kw.length > 0 && (
                      <Badge variant="outline" className="text-xs">
                        {t("keywordsLabel")}: {kw.join(", ")}
                      </Badge>
                    )}
                    {inc.length > 0 && (
                      <Badge variant="secondary" className="text-xs">
                        {t("usersInclude")}: {inc.join(", ")}
                      </Badge>
                    )}
                    {exc.length > 0 && (
                      <Badge variant="destructive" className="text-xs">
                        {t("usersExclude")}: {exc.join(", ")}
                      </Badge>
                    )}
                  </CardFooter>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <RuleEditorSheet
        open={editorOpen}
        isNew={editorIsNew}
        rule={editingRule}
        rulesSha={data.rulesSha}
        rulesFormat={data.rulesFormat}
        drivers={data.drivers}
        platforms={data.platforms}
        onOpenChange={setEditorOpen}
        onSaved={refreshAll}
      />

      <RuleSimulatorSheet
        open={simOpen}
        drivers={data.drivers}
        platforms={data.platforms}
        rules={data.rules}
        onOpenChange={setSimOpen}
      />

      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteRuleTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("deleteRuleBody")}
              {deleteTarget?.id ? (
                <span className="mt-2 block font-mono text-xs text-foreground">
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
