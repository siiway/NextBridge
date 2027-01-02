import { memo, useEffect, useMemo, useRef, useState } from "react";
import { ChevronRightIcon, CopyIcon, HistoryIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { SmartCombobox } from "@/components/smart-combobox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Combobox } from "@/components/ui/combobox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TabsContent } from "@/components/ui/tabs";
import { useAppData } from "@/context/app-data-context";
import { useI18n } from "@/context/i18n-context";
import { api } from "@/lib/api";
import type { LogEntry } from "@/lib/types";
import { RecordSheet, RecordStatus, SearchRecords, useRecordPage } from "./RecordTools";

const levels = {
  DEBUG: "secondary",
  INFO: "info",
  WARNING: "warning",
  ERROR: "destructive",
  CRITICAL: "destructive",
} as const;

function moduleName(entry: LogEntry) {
  return entry.name || entry.source;
}

const LogRow = memo(function LogRow({
  entry,
  onSelect,
}: {
  entry: LogEntry;
  onSelect: (row: LogEntry) => void;
}) {
  const { t } = useI18n();
  const time = (entry.ts || "").slice(11, 19);
  const level = entry.level === "WARNING" ? "WARN" : entry.level === "CRITICAL" ? "CRIT" : entry.level;
  return (
    <TableRow className="cursor-pointer" onClick={() => onSelect(entry)}>
      <TableCell className="text-xs text-muted-foreground tabular-nums">
        <time dateTime={entry.ts} title={entry.ts}>
          {time}
        </time>
        <span className="mt-1 block sm:hidden">
          <LevelBadge entry={entry} label={level} />
        </span>
      </TableCell>
      <TableCell className="hidden sm:table-cell">
        <LevelBadge entry={entry} label={level} />
      </TableCell>
      <TableCell className="hidden truncate font-mono text-xs lg:table-cell">
        <span className="block truncate" title={moduleName(entry)}>
          {moduleName(entry)}
        </span>
      </TableCell>
      <TableCell>
        <span className="block truncate font-mono text-xs text-muted-foreground lg:hidden">
          {moduleName(entry)}
        </span>
        <span className="line-clamp-2 whitespace-pre-wrap [overflow-wrap:anywhere] sm:block sm:truncate">
          {entry.message}
        </span>
      </TableCell>
      <TableCell className="px-0 text-right">
        <Button
          variant="ghost"
          size="icon-sm"
          className="pointer-coarse:size-11"
          aria-label={`${t("colDetail")} ${time} #${entry.seq}`}
        >
          <ChevronRightIcon />
        </Button>
      </TableCell>
    </TableRow>
  );
});

function LevelBadge({ entry, label }: { entry: LogEntry; label: string }) {
  return <Badge variant={levels[entry.level as keyof typeof levels] ?? "outline"}>{label}</Badge>;
}

function LogTable({ rows, paused }: { rows: LogEntry[]; paused: boolean }) {
  const { t, lang } = useI18n();
  const scroll = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<LogEntry | null>(null);
  const level = lang === "zh" ? "级别" : "Level";
  const message = lang === "zh" ? "日志内容" : "Message";
  useEffect(() => {
    const node = scroll.current;
    if (node && !paused && !selected) node.scrollTop = node.scrollHeight;
  }, [rows, paused, selected]);

  return (
    <>
      <div
        role="log"
        aria-label={t("tabLogs")}
        aria-live="off"
        ref={scroll}
        className="max-h-[60dvh] overflow-y-auto overscroll-contain [&>[data-slot=table-container]]:overflow-visible"
      >
        <Table className="table-fixed">
          <TableHeader className="sticky top-0 bg-card">
            <TableRow>
              <TableHead className="w-20">{t("colTime")}</TableHead>
              <TableHead className="hidden w-24 sm:table-cell">{level}</TableHead>
              <TableHead className="hidden w-28 lg:table-cell">{t("sourceLabel")}</TableHead>
              <TableHead>{message}</TableHead>
              <TableHead className="w-11">
                <span className="sr-only">{t("colDetail")}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((entry) => (
              <LogRow key={entry.seq} entry={entry} onSelect={setSelected} />
            ))}
          </TableBody>
        </Table>
      </div>
      {selected && (
        <RecordSheet
          title={`${t("tabLogs")} #${selected.seq}`}
          summary={moduleName(selected)}
          onClose={() => setSelected(null)}
          fields={{
            [t("colTime")]: selected.ts,
            [level]: selected.level,
            [t("sourceLabel")]: selected.source,
            [lang === "zh" ? "模块" : "Module"]: selected.name || "—",
          }}
        >
          <Card>
            <CardHeader>
              <CardTitle>{message}</CardTitle>
            </CardHeader>
            <CardContent>
              <pre className="whitespace-pre-wrap text-xs/relaxed">{selected.message}</pre>
            </CardContent>
          </Card>
        </RecordSheet>
      )}
    </>
  );
}

export function LiveLogs({ active, paused }: { active: boolean; paused: boolean }) {
  const { liveLogs, data } = useAppData();
  const limit = data.summary?.log_memory_limit ?? 300;
  const [history, setHistory] = useState<LogEntry[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const { t, lang } = useI18n();
  const [level, setLevel] = useState("ALL");
  const [source, setSource] = useState("");
  const [query, setQuery] = useState("");
  const [clearedSeq, setClearedSeq] = useState(0);
  const rows = useMemo(() => {
    if (!active) return [];
    const term = query.trim().toLowerCase();
    // A history request can overlap incoming SSE entries. Merge by sequence once.
    const firstLive = liveLogs[0]?.seq ?? Infinity;
    const earlier = history.filter((entry) => entry.seq < firstLive);
    return [...earlier, ...liveLogs]
      .slice(-limit)
      .filter(
        (entry) =>
          entry.seq > clearedSeq &&
          (level === "ALL" || level === entry.level) &&
          (!source || moduleName(entry) === source) &&
          (!term || `${moduleName(entry)} ${entry.message}`.toLowerCase().includes(term)),
      );
  }, [active, history, liveLogs, limit, clearedSeq, level, source, query]);
  const { visible, footer, resetPage } = useRecordPage([...rows].reverse(), 300);
  useEffect(() => {
    resetPage();
  }, [level, source, query, clearedSeq]);

  async function loadHistory() {
    setLoadingHistory(true);
    try {
      const { logs } = await api.getLogs({ limit });
      setHistory(logs);
      setClearedSeq(0);
      resetPage();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("actionFailed"));
    } finally {
      setLoadingHistory(false);
    }
  }
  if (!active) return null;
  const sources = [...new Set([...history, ...liveLogs].map(moduleName).filter(Boolean))].sort();

  async function copyLogs() {
    const text = rows
      .map(
        (row) =>
          `[${(row.ts || "").slice(11, 19)}] [${row.level}] ${row.name ? `${row.name} | ` : ""}${row.message}`,
      )
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t("copied"));
    } catch {
      toast.error(t("actionFailed"));
    }
  }

  function resetFilters() {
    setQuery("");
    setSource("");
    setLevel("ALL");
  }

  return (
    <TabsContent value="logs" className="min-w-0">
      <Card>
        <CardHeader className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="tabular-nums">
              {t("tabLogs")} ({rows.length})
            </CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              {limit > 300 && (
                <Button variant="outline" size="sm" disabled={loadingHistory} onClick={loadHistory}>
                  <HistoryIcon data-icon="inline-start" />
                  {loadingHistory
                    ? t("loading")
                    : lang === "zh"
                      ? "读取缓冲历史"
                      : "Load buffered history"}
                </Button>
              )}
              <Button variant="outline" size="sm" disabled={!rows.length} onClick={copyLogs}>
                <CopyIcon data-icon="inline-start" />
                {t("copyLogs")}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={!rows.length}
                onClick={() => setClearedSeq(liveLogs.at(-1)?.seq ?? history.at(-1)?.seq ?? 0)}
              >
                <Trash2Icon data-icon="inline-start" />
                {t("clearView")}
              </Button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SearchRecords label={t("searchLogs")} value={query} onChange={setQuery} />
            <label className="sr-only" htmlFor="log-level">
              {lang === "zh" ? "日志级别" : "Log level"}
            </label>
            <Combobox
              id="log-level"
              className="w-28 sm:w-36"
              searchable={false}
              value={level}
              onValueChange={setLevel}
              options={[
                { value: "ALL", label: lang === "zh" ? "全部级别" : "All levels" },
                ...Object.keys(levels).map((value) => ({ value, label: value })),
              ]}
            />
            <SmartCombobox
              className="max-sm:flex-1 sm:w-44"
              value={source}
              showClear
              placeholder={t("sourcePlaceholder")}
              emptyText={t("commandEmpty")}
              onValueChange={setSource}
              options={[
                { value: "", label: t("allSources") },
                ...sources.map((name) => ({ value: name, label: name })),
              ]}
            />
          </div>
        </CardHeader>
        <CardContent className="min-w-0">
          {rows.length ? (
            <LogTable rows={visible.reverse()} paused={paused} />
          ) : (
            <RecordStatus
              empty={t("noLogs")}
              onReset={query || source || level !== "ALL" ? resetFilters : undefined}
            />
          )}
        </CardContent>
        {footer}
      </Card>
    </TabsContent>
  );
}
