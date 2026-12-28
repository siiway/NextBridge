import { useState } from "react";
import { ChevronRightIcon } from "lucide-react";
import { SmartCombobox } from "@/components/smart-combobox";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TabsContent } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useI18n } from "@/context/i18n-context";
import type { AuditEntry } from "@/lib/types";
import { RecordSheet, RecordStatus, SearchRecords, useRecordPage } from "./RecordTools";

function parseChanges(text: string | null) {
  if (!text) return null;
  try {
    const value = JSON.parse(text);
    if (!value?.changes || typeof value.changes !== "object" || Array.isArray(value.changes))
      return null;
    return { changes: value.changes as Record<string, unknown>, truncated: value.truncated === true };
  } catch {
    // Older entries may be plain text or truncated JSON.
    return null;
  }
}

function AuditChanges({ entry }: { entry: AuditEntry }) {
  const { lang } = useI18n();
  const before = parseChanges(entry.before);
  const after = parseChanges(entry.after);
  const left = lang === "zh" ? "变更前" : "Before";
  const right = lang === "zh" ? "变更后" : "After";
  if (!before || !after) {
    return (["before", "after"] as const).map(
      (key) =>
        entry[key] && (
          <Card key={key}>
            <CardHeader>
              <CardTitle>{key === "before" ? left : right}</CardTitle>
            </CardHeader>
            <CardContent>
              <pre className="whitespace-pre-wrap text-xs/relaxed">{entry[key]}</pre>
            </CardContent>
          </Card>
        ),
    );
  }
  const paths = Object.keys(after.changes);
  function display(value: unknown) {
    if (value === "[redacted]") return lang === "zh" ? "已脱敏" : "Redacted";
    if (value === "[missing]") return "—";
    return String(value);
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>{lang === "zh" ? "配置变更" : "Configuration changes"}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {paths.length ? (
          <Table className="table-fixed">
            <TableHeader>
              <TableRow>
                <TableHead className="w-1/2">{lang === "zh" ? "字段" : "Field"}</TableHead>
                <TableHead>{left}</TableHead>
                <TableHead>{right}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paths.map((path) => (
                <TableRow key={path} className="[&_td]:whitespace-normal">
                  <TableCell className="font-mono text-xs">{path}</TableCell>
                  <TableCell>{display(before.changes[path])}</TableCell>
                  <TableCell>{display(after.changes[path])}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <p>{lang === "zh" ? "没有字段值变化" : "No field values changed"}</p>
        )}
        {after.truncated && (
          <p className="text-muted-foreground">
            {lang === "zh" ? "仅显示部分变更" : "Some changes were omitted"}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function AuditTable({ entries }: { entries: AuditEntry[] }) {
  const { t } = useI18n();
  const [selected, setSelected] = useState<AuditEntry | null>(null);
  const resultLabel = (entry: AuditEntry) =>
    t(entry.result === "ok" ? "auditResultOk" : "auditResultFail");
  return (
    <>
      <Table className="table-fixed">
        <TableHeader>
          <TableRow>
            <TableHead className="hidden w-28 sm:table-cell">{t("colTime")}</TableHead>
            <TableHead>{t("colEvent")}</TableHead>
            <TableHead className="hidden lg:table-cell">{t("colTarget")}</TableHead>
            <TableHead className="hidden md:table-cell">{t("colActor")}</TableHead>
            <TableHead className="w-20 sm:w-24">{t("colResult")}</TableHead>
            <TableHead className="w-12 text-right sm:w-20">
              <span className="max-sm:sr-only">{t("colDetail")}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {entries.map((entry, index) => (
            <TableRow
              key={`${entry.ts}:${index}`}
              className="cursor-pointer"
              onClick={() => setSelected(entry)}
            >
              <TableCell className="hidden text-xs text-muted-foreground tabular-nums sm:table-cell">
                {entry.ts.slice(0, 10)}
                <br />
                {entry.ts.slice(11, 19)}
              </TableCell>
              <TableCell>
                <div className="truncate font-medium">{entry.event}</div>
                <div className="truncate text-xs text-muted-foreground sm:hidden">
                  {entry.ts.replace("T", " ").slice(0, 19)}
                </div>
                <div className="truncate font-mono text-xs text-muted-foreground lg:hidden">
                  {entry.target}
                </div>
                {entry.error && <div className="truncate text-xs text-destructive">{entry.error}</div>}
              </TableCell>
              <TableCell className="hidden truncate font-mono text-xs lg:table-cell">
                {entry.target || "—"}
              </TableCell>
              <TableCell className="hidden md:table-cell">
                <div className="truncate">{entry.actor || "—"}</div>
                <div className="truncate font-mono text-xs text-muted-foreground">{entry.source_ip}</div>
              </TableCell>
              <TableCell>
                <Badge variant={entry.result === "ok" ? "success" : "destructive"}>
                  {resultLabel(entry)}
                </Badge>
              </TableCell>
              <TableCell className="px-0 text-right">
                <Button
                  size="icon-sm"
                  variant="ghost"
                  className="pointer-coarse:size-11"
                  aria-label={`${t("colDetail")} ${entry.event} ${entry.ts}`}
                >
                  <ChevronRightIcon />
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {selected && (
        <RecordSheet
          title={t("tabAudit")}
          summary={selected.event}
          onClose={() => setSelected(null)}
          fields={{
            [t("colEvent")]: selected.event,
            [t("colResult")]: resultLabel(selected),
            [t("colTime")]: selected.ts,
            [t("colTarget")]: selected.target || "—",
            [t("colActor")]: [selected.actor, selected.source_ip].filter(Boolean).join(" / ") || "—",
            ...(selected.user_agent ? { "User-Agent": selected.user_agent } : {}),
          }}
        >
          {selected.error && (
            <Alert variant="destructive">
              <AlertDescription className="whitespace-pre-wrap">{selected.error}</AlertDescription>
            </Alert>
          )}
          <AuditChanges entry={selected} />
        </RecordSheet>
      )}
    </>
  );
}

export function AuditRecords({
  rows,
  loading,
  error,
}: {
  rows: AuditEntry[];
  loading: boolean;
  error: string;
}) {
  const { t, lang } = useI18n();
  const [query, setQuery] = useState("");
  const [event, setEvent] = useState("");
  const [result, setResult] = useState("all");
  const term = query.trim().toLowerCase();
  const filtered = rows.filter((row) => {
    if (result !== "all" && (row.result === "ok") !== (result === "ok")) return false;
    if (event && event !== row.event) return false;
    return (
      !term ||
      [row.event, row.target, row.actor, row.source_ip, row.user_agent, row.error]
        .join(" ")
        .toLowerCase()
        .includes(term)
    );
  });
  const events = [...new Set(rows.map((row) => row.event))].sort();
  const { visible, footer, resetPage } = useRecordPage(filtered);
  function reset() {
    setQuery("");
    setEvent("");
    setResult("all");
    resetPage();
  }
  return (
    <TabsContent value="audit" className="min-w-0">
      <Card aria-busy={loading}>
        <CardHeader className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle className="tabular-nums">
              {t("tabAudit")} ({filtered.length})
            </CardTitle>
            <ToggleGroup
              type="single"
              size="sm"
              variant="outline"
              aria-label={t("colResult")}
              value={result}
              onValueChange={(value) => {
                if (value) {
                  setResult(value);
                  resetPage();
                }
              }}
            >
              <ToggleGroupItem value="all">{t("filterAll")}</ToggleGroupItem>
              <ToggleGroupItem value="ok">{t("auditResultOk")}</ToggleGroupItem>
              <ToggleGroupItem value="fail">{t("auditResultFail")}</ToggleGroupItem>
            </ToggleGroup>
          </div>
          <div className="flex flex-wrap gap-2">
            <SearchRecords
              label={
                lang === "zh"
                  ? "搜索事件、目标、操作者、IP 或 User-Agent…"
                  : "Search events, targets, actors, IPs or User-Agent…"
              }
              value={query}
              onChange={(next) => {
                setQuery(next);
                resetPage();
              }}
            />
            <SmartCombobox
              className="sm:w-48"
              placeholder={t("colEvent")}
              value={event}
              showClear
              options={[
                { value: "", label: lang === "zh" ? "全部事件" : "All events" },
                ...events.map((name) => ({ value: name, label: name })),
              ]}
              onValueChange={(next) => {
                setEvent(next);
                resetPage();
              }}
            />
          </div>
          <CardDescription>{t("auditNote")}</CardDescription>
        </CardHeader>
        <CardContent>
          {loading || error || !visible.length ? (
            <RecordStatus
              empty={t("noAudit")}
              loading={loading}
              error={error}
              onReset={query || event || result !== "all" ? reset : undefined}
            />
          ) : (
            <AuditTable entries={visible} />
          )}
        </CardContent>
        {!loading && !error && footer}
      </Card>
    </TabsContent>
  );
}
