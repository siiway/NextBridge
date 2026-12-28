import * as React from "react";
import {
  CheckCircle2Icon,
  CopyIcon,
  HistoryIcon,
  InfoIcon,
  Link2Icon,
  PauseIcon,
  PlayIcon,
  RefreshCwIcon,
  SearchIcon,
  ShieldIcon,
  TerminalIcon,
  Trash2Icon,
  UnlinkIcon,
  XCircleIcon,
} from "lucide-react";
import { toast } from "sonner";
import { DocsLinkButton } from "@/components/config-help";
import { SmartCombobox, type SmartComboOption } from "@/components/smart-combobox";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import {
  Item,
  ItemContent,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useAppData } from "@/context/app-data-context";
import { useI18n } from "@/context/i18n-context";
import { api } from "@/lib/api";
import type { AuditEntry, BindingGroup } from "@/lib/types";
import { cn } from "@/lib/utils";

export function ActivityView({
  activeTab,
  onTabChange,
}: {
  activeTab?: "logs" | "audit" | "bindings";
  onTabChange?: (next: "logs" | "audit" | "bindings") => void;
}) {
  const { t } = useI18n();
  const { liveLogs, data } = useAppData();

  const [localTab, setLocalTab] = React.useState<"logs" | "audit" | "bindings">("logs");
  const tab = activeTab ?? localTab;
  const setTab = React.useCallback(
    (next: "logs" | "audit" | "bindings") => {
      if (onTabChange) onTabChange(next);
      else setLocalTab(next);
    },
    [onTabChange],
  );
  const [logLevel, setLogLevel] = React.useState("ALL");
  const [logSource, setLogSource] = React.useState("");
  const [logQuery, setLogQuery] = React.useState("");
  const [paused, setPaused] = React.useState(false);
  const [clearedSeq, setClearedSeq] = React.useState(0);
  const logContainerRef = React.useRef<HTMLDivElement | null>(null);

  const [auditEntries, setAuditEntries] = React.useState<AuditEntry[]>([]);
  const [bindings, setBindings] = React.useState<BindingGroup[]>([]);
  const [bindingQuery, setBindingQuery] = React.useState("");
  const [loadingTab, setLoadingTab] = React.useState(false);
  const [unbindTarget, setUnbindTarget] = React.useState<{
    instanceId: string;
    userId: string;
  } | null>(null);

  const globalCfg = (data.config.global || {}) as Record<string, unknown>;
  const cmdPrefix = String(globalCfg.command_prefix ?? "nb");

  const loadAudit = React.useCallback(async () => {
    setLoadingTab(true);
    try {
      const res = await api.getAudit(100);
      setAuditEntries(res.entries);
    } catch {
      // ignore
    } finally {
      setLoadingTab(false);
    }
  }, []);

  const loadBindings = React.useCallback(async (q = "") => {
    setLoadingTab(true);
    try {
      const res = await api.getBindings(q.trim());
      setBindings(res.bindings);
    } catch {
      // ignore
    } finally {
      setLoadingTab(false);
    }
  }, []);

  React.useEffect(() => {
    if (tab === "audit") void loadAudit();
    if (tab === "bindings") void loadBindings(bindingQuery);
  }, [tab, loadAudit, loadBindings, bindingQuery]);

  React.useEffect(() => {
    if (!paused && tab === "logs" && logContainerRef.current) {
      logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
    }
  }, [liveLogs, paused, tab]);

  const sourceOptions = React.useMemo<SmartComboOption[]>(() => {
    const names = new Set<string>();
    for (const l of liveLogs) {
      const src = l.name || l.source;
      if (src) names.add(src);
    }
    return [
      { value: "", label: t("allSources") },
      ...Array.from(names)
        .sort()
        .map((n) => ({ value: n, label: n })),
    ];
  }, [liveLogs, t]);

  const filteredLogs = React.useMemo(() => {
    const q = logQuery.trim().toLowerCase();
    return liveLogs.filter((entry) => {
      if (entry.seq <= clearedSeq) return false;
      if (logLevel !== "ALL" && entry.level !== logLevel) return false;
      const src = entry.name || entry.source;
      if (logSource && src !== logSource) return false;
      if (!q) return true;
      return `${src} ${entry.message}`.toLowerCase().includes(q);
    });
  }, [liveLogs, clearedSeq, logLevel, logSource, logQuery]);

  async function copyLogs() {
    const text = filteredLogs
      .map(
        (l) =>
          `[${(l.ts || "").slice(11, 19)}] [${l.level}] ${l.name ? `${l.name} | ` : ""}${l.message}`,
      )
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t("copied"));
    } catch {
      toast.error(t("actionFailed"));
    }
  }

  async function confirmUnbind() {
    if (!unbindTarget) return;
    const { instanceId, userId } = unbindTarget;
    setUnbindTarget(null);
    try {
      await api.deleteBinding(instanceId, userId);
      toast.success(t("unbindDone"));
      await loadBindings(bindingQuery);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("actionFailed"));
    }
  }

  function levelBadgeClass(level: string) {
    if (level === "ERROR" || level === "CRITICAL") return "text-destructive";
    if (level === "WARNING") return "text-status-warning";
    if (level === "DEBUG") return "text-muted-foreground";
    return "text-foreground";
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{t("navActivity")}</h1>
        <p className="text-sm text-muted-foreground">{t("activityDesc")}</p>
      </div>

      <Tabs
        value={tab}
        onValueChange={(v) => {
          if (v === "logs" || v === "audit" || v === "bindings") setTab(v);
        }}
        className="gap-5"
      >
        <TabsList className="max-sm:w-full max-sm:[&_svg]:hidden">
          <TabsTrigger value="logs">
            <TerminalIcon data-icon="inline-start" />
            {t("tabLogs")}
          </TabsTrigger>
          <TabsTrigger value="audit">
            <HistoryIcon data-icon="inline-start" />
            {t("tabAudit")}
          </TabsTrigger>
          <TabsTrigger value="bindings">
            <Link2Icon data-icon="inline-start" />
            {t("tabBindings")}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="logs" className="flex flex-col gap-4">
          <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
            <ToggleGroup
              type="single"
              variant="outline"
              spacing={0}
              aria-label={t("tabLogs")}
              className="max-sm:w-full max-sm:*:flex-1"
              value={logLevel}
              onValueChange={(next) => {
                if (next) setLogLevel(next);
              }}
            >
              {["ALL", "DEBUG", "INFO", "WARNING", "ERROR"].map((lvl) => (
                <ToggleGroupItem key={lvl} value={lvl} className="font-mono text-xs">
                  {lvl === "WARNING" ? "WARN" : lvl}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>

            <div className="flex flex-wrap items-center gap-2">
              <div className="w-full sm:w-48">
                <SmartCombobox
                  options={sourceOptions}
                  value={logSource}
                  showClear
                  placeholder={t("sourcePlaceholder")}
                  emptyText={t("commandEmpty")}
                  onValueChange={setLogSource}
                />
              </div>
              <InputGroup className="w-full sm:w-52">
                <InputGroupAddon>
                  <SearchIcon />
                </InputGroupAddon>
                <InputGroupInput
                  aria-label={t("searchLogs")}
                  placeholder={t("searchLogs")}
                  value={logQuery}
                  onChange={(e) => setLogQuery(e.target.value)}
                />
              </InputGroup>
              <Button
                variant="outline"
                onClick={() => setPaused((v) => !v)}
              >
                {paused ? (
                  <PlayIcon data-icon="inline-start" />
                ) : (
                  <PauseIcon data-icon="inline-start" />
                )}
                {paused ? t("resumeScroll") : t("pauseScroll")}
              </Button>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t("copyLogs")}
                    onClick={() => void copyLogs()}
                  >
                    <CopyIcon />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t("copyLogs")}</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t("clearView")}
                    onClick={() =>
                      setClearedSeq(liveLogs.reduce((m, l) => Math.max(m, l.seq), 0))
                    }
                  >
                    <Trash2Icon />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t("clearView")}</TooltipContent>
              </Tooltip>
            </div>
          </div>

          <Card className="overflow-hidden pb-0">
            <CardHeader className="border-b">
              <div className="flex items-center gap-2">
                <CardTitle>{t("tabLogs")}</CardTitle>
                <Badge variant="secondary" className="font-mono text-xs tabular-nums">
                  {filteredLogs.length}
                </Badge>
              </div>
              <CardAction>
                <Badge variant={paused ? "outline" : "secondary"}>
                  {paused ? t("resumeScroll") : t("liveConnected")}
                </Badge>
              </CardAction>
            </CardHeader>
            <CardContent className="p-0">
              <div
                ref={logContainerRef}
                role="log"
                aria-live="off"
                className="nb-scroll-stable h-[min(65dvh,32.5rem)] overflow-y-auto bg-muted/20 p-3 font-mono text-xs leading-relaxed"
              >
                {filteredLogs.length === 0 ? (
                  <div className="flex h-full items-center justify-center text-muted-foreground">
                    {t("noLogs")}
                  </div>
                ) : (
                  <div className="flex flex-col gap-0.5">
                    {filteredLogs.map((entry) => {
                      const shortLvl =
                        entry.level === "WARNING"
                          ? "WARN"
                          : entry.level === "CRITICAL"
                            ? "CRIT"
                            : entry.level.slice(0, 5);
                      return (
                        <div
                          key={entry.seq}
                          className="grid grid-cols-[4rem_3rem_minmax(0,1fr)] items-baseline gap-x-2 sm:grid-cols-[4rem_3rem_minmax(4.5rem,8rem)_minmax(0,1fr)] rounded px-1.5 py-0.5 hover:bg-muted/60"
                        >
                          <span className="text-muted-foreground tabular-nums">
                            {(entry.ts || "").slice(11, 19)}
                          </span>
                          <span
                            className={cn("font-semibold", levelBadgeClass(entry.level))}
                          >
                            {shortLvl}
                          </span>
                          <span className="truncate text-muted-foreground">
                            {entry.name || entry.source}
                          </span>
                          <span className="whitespace-pre-wrap text-foreground [overflow-wrap:anywhere] max-sm:col-span-full">
                            {entry.message}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="audit">
          <Card>
            <CardHeader>
              <CardTitle>{t("tabAudit")}</CardTitle>
              <CardDescription>{t("auditNote")}</CardDescription>
              <CardAction>
                <Button variant="outline" onClick={() => void loadAudit()}>
                  <RefreshCwIcon data-icon="inline-start" />
                  {t("refresh")}
                </Button>
              </CardAction>
            </CardHeader>
            <CardContent>
              {loadingTab && auditEntries.length === 0 ? (
                <div className="flex flex-col gap-3">
                  {[0, 1, 2, 3].map((idx) => (
                    <Skeleton key={idx} className="h-10 w-full" />
                  ))}
                </div>
              ) : auditEntries.length === 0 ? (
                <Empty className="border">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <HistoryIcon />
                    </EmptyMedia>
                    <EmptyTitle>{t("noAudit")}</EmptyTitle>
                  </EmptyHeader>
                </Empty>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("colTime")}</TableHead>
                      <TableHead>{t("colResult")}</TableHead>
                      <TableHead>{t("colEvent")}</TableHead>
                      <TableHead>{t("colTarget")}</TableHead>
                      <TableHead>{t("colActor")}</TableHead>
                      <TableHead>{t("colDetail")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {auditEntries.map((ev, idx) => (
                      <TableRow key={idx}>
                        <TableCell className="whitespace-nowrap font-mono text-xs text-muted-foreground tabular-nums">
                          {(ev.ts || "").replace("T", " ").slice(0, 19)}
                        </TableCell>
                        <TableCell>
                          {ev.result === "ok" ? (
                            <Badge variant="secondary" className="gap-1">
                              <CheckCircle2Icon
                                data-icon="inline-start"
                                className="text-status-healthy"
                              />
                              {t("auditResultOk")}
                            </Badge>
                          ) : (
                            <Badge variant="destructive" className="gap-1">
                              <XCircleIcon data-icon="inline-start" />
                              {t("auditResultFail")}
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="font-mono text-xs font-medium">
                          {ev.event}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {ev.target || "-"}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {ev.actor || "-"}
                          {ev.source_ip ? ` · ${ev.source_ip}` : ""}
                        </TableCell>
                        <TableCell className="max-w-xs truncate font-mono text-xs text-destructive">
                          {ev.error || "-"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="bindings" className="flex flex-col gap-4">
          <Alert>
            <InfoIcon />
            <AlertTitle className="flex flex-wrap items-center justify-between gap-2">
              <span>{t("bindingsInfoTitle")}</span>
              <DocsLinkButton slug="user-commands" variant="link" size="sm" />
            </AlertTitle>
            <AlertDescription>
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
                /{cmdPrefix} bind
              </code>
              {t("bindingsInfoSuffix")}
            </AlertDescription>
          </Alert>

          <Card>
            <CardHeader>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <InputGroup className="w-full sm:w-80">
                  <InputGroupAddon>
                    <SearchIcon />
                  </InputGroupAddon>
                  <InputGroupInput
                    aria-label={t("searchBindings")}
                    placeholder={t("searchBindings")}
                    value={bindingQuery}
                    onChange={(e) => setBindingQuery(e.target.value)}
                  />
                </InputGroup>
                <Button
                  variant="outline"
                  onClick={() => void loadBindings(bindingQuery)}
                >
                  <RefreshCwIcon data-icon="inline-start" />
                  {t("refresh")}
                </Button>
              </div>
            </CardHeader>

            <CardContent>
              {loadingTab && bindings.length === 0 ? (
                <div className="flex flex-col gap-3">
                  {[0, 1, 2].map((idx) => (
                    <Skeleton key={idx} className="h-16 w-full" />
                  ))}
                </div>
              ) : bindings.length === 0 ? (
                <Empty className="border">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <Link2Icon />
                    </EmptyMedia>
                    <EmptyTitle>{t("noBindings")}</EmptyTitle>
                  </EmptyHeader>
                </Empty>
              ) : (
                <ItemGroup className="gap-3">
                  {bindings.map((group) => (
                    <Item
                      key={group.global_user_id}
                      variant="outline"
                      className="flex-col items-stretch gap-3"
                    >
                      <div className="flex items-center gap-2">
                        <ItemMedia variant="icon">
                          <ShieldIcon className="text-muted-foreground" />
                        </ItemMedia>
                        <ItemContent>
                          <ItemTitle className="font-mono text-xs [overflow-wrap:anywhere]">
                            {group.global_user_id}
                          </ItemTitle>
                        </ItemContent>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {group.members.map((m) => (
                          <div
                            key={`${m.instance_id}:${m.platform_user_id}`}
                            className="inline-flex max-w-full items-center gap-1 rounded-md border bg-muted/40 py-0.5 pr-1 pl-2"
                          >
                            <Badge variant="secondary" className="max-w-1/2 font-mono text-xs">
                              <span className="truncate">{m.instance_id}</span>
                            </Badge>
                            <span className="truncate font-mono text-xs text-muted-foreground">
                              {m.display_name || m.platform_user_id}
                            </span>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="icon-xs"
                                  aria-label={`${t("unbind")} ${m.instance_id} ${m.platform_user_id}`}
                                  onClick={() =>
                                    setUnbindTarget({
                                      instanceId: m.instance_id,
                                      userId: m.platform_user_id,
                                    })
                                  }
                                >
                                  <UnlinkIcon />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>{t("unbind")}</TooltipContent>
                            </Tooltip>
                          </div>
                        ))}
                      </div>
                    </Item>
                  ))}
                </ItemGroup>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <AlertDialog
        open={Boolean(unbindTarget)}
        onOpenChange={(open) => {
          if (!open) setUnbindTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("unbindTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("unbindBody")}
              {unbindTarget && (
                <span className="mt-2 block font-mono text-xs text-foreground">
                  {unbindTarget.instanceId} / {unbindTarget.userId}
                </span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => void confirmUnbind()}
            >
              {t("unbind")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
