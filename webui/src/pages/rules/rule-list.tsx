import * as React from "react";
import {
  ArrowLeftRightIcon,
  ArrowRightIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  EllipsisIcon,
  EyeIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  Trash2Icon,
} from "lucide-react";
import { PlatformIcon } from "@/components/platform-icon";
import { SmartCombobox, type SmartComboOption } from "@/components/smart-combobox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Pagination, PaginationContent, PaginationItem } from "@/components/ui/pagination";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useAppData } from "@/context/app-data-context";
import { useI18n } from "@/context/i18n-context";
import type { RuleObject } from "@/lib/types";

export type RuleAction = "details" | "edit" | "duplicate" | "delete";
type ActionHandler = (action: RuleAction, rule: RuleObject) => void;
const pageSize = 12;

function RuleMenu({ rule, onAction }: { rule: RuleObject; onAction: ActionHandler }) {
  const { t } = useI18n();
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`${t("colAction")}: ${rule.id || "(auto)"}`}>
          <EllipsisIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-40">
        <DropdownMenuGroup>
          <DropdownMenuItem onSelect={() => onAction("details", rule)}>
            <EyeIcon />
            {t("colDetail")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onAction("edit", rule)}>
            <PencilIcon />
            {t("edit")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onAction("duplicate", rule)}>
            <CopyIcon />
            {t("duplicate")}
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem
            variant="destructive"
            disabled={!rule.id}
            onSelect={() => onAction("delete", rule)}
          >
            <Trash2Icon />
            {t("delete")}
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function RoutePath({ rule }: { rule: RuleObject }) {
  const { data } = useAppData();
  const connect = rule.type === "connect";
  const members = Object.entries(rule.channels ?? {});
  const left = connect ? members.slice(0, 1) : Object.entries(rule.from ?? {});
  const right = connect ? members.slice(1) : Object.entries(rule.to ?? {});
  const Arrow = connect ? ArrowLeftRightIcon : ArrowRightIcon;

  function endpoint(entries: [string, Record<string, unknown>][]) {
    if (!entries.length) return <span className="flex-1 text-muted-foreground">—</span>;
    const [id, fields] = entries[0];
    const address = Object.entries(fields ?? {}).find(([key]) => key !== "msg");
    const platform = data.drivers[id]?.platform;
    return (
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        {platform && <PlatformIcon platform={platform} className="size-4 shrink-0" />}
        <div className="flex min-w-0 flex-col">
          <span className="truncate" title={id}>
            {id}
          </span>
          {address && (
            <span className="truncate text-xs text-muted-foreground">
              {address[0]}={String(address[1])}
            </span>
          )}
        </div>
        {entries.length > 1 && <Badge variant="outline">+{entries.length - 1}</Badge>}
      </div>
    );
  }

  return (
    <div className="flex min-w-0 items-center gap-2 text-sm">
      {endpoint(left)}
      <Arrow className="size-4 shrink-0 text-muted-foreground" />
      {endpoint(right)}
    </div>
  );
}

export function RuleList({ onAction, onCreate }: { onAction: ActionHandler; onCreate: () => void }) {
  const { data } = useAppData();
  const { t, lang } = useI18n();
  const [filterType, setFilterType] = React.useState<"all" | "connect" | "forward">("all");
  const [filterInstance, setFilterInstance] = React.useState("");
  const [search, setSearch] = React.useState("");
  const [page, setPage] = React.useState(1);

  const instanceOptions = React.useMemo<SmartComboOption[]>(() => {
    const ids = new Set<string>(Object.keys(data.drivers));
    for (const r of data.rules) {
      const bucket = r.type === "connect" ? r.channels : { ...(r.from || {}), ...(r.to || {}) };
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
  const pageCount = Math.ceil(filtered.length / pageSize);
  const current = Math.min(page, pageCount || 1);
  const rows = filtered.slice((current - 1) * pageSize, current * pageSize);
  const hasFilters = Boolean(search || filterInstance || filterType !== "all");
  const channels = lang === "zh" ? "频道" : "Channels";
  const filters = lang === "zh" ? "过滤条件" : "Filters";

  function reset() {
    setSearch("");
    setFilterType("all");
    setFilterInstance("");
    setPage(1);
  }

  function name(rule: RuleObject) {
    return (
      <button
        type="button"
        onClick={() => onAction("details", rule)}
        title={rule.id}
        className="block max-w-full cursor-pointer truncate rounded-sm py-1 text-left font-medium hover:underline focus-visible:ring-2 focus-visible:ring-ring"
      >
        {rule.id || "(auto)"}
      </button>
    );
  }

  function direction(rule: RuleObject) {
    const connect = rule.type === "connect";
    return (
      <Badge variant={connect ? "secondary" : "outline"}>
        {t(connect ? "typeConnect" : "typeForward")}
      </Badge>
    );
  }

  function conditions(rule: RuleObject) {
    const groups = [
      [t("keywordsLabel"), rule.match?.keywords],
      [t("usersInclude"), rule.match?.users?.include],
      [t("usersExclude"), rule.match?.users?.exclude],
    ] as const;
    return groups
      .flatMap(([label, values]) => (values?.length ? [`${label}: ${values.join(", ")}`] : []))
      .join(" · ");
  }

  return (
    <Card className="@container min-w-0">
      <CardHeader className="flex flex-col items-stretch gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle className="text-base tabular-nums">
            {t("manageRules")} ({filtered.length})
          </CardTitle>
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={filterType}
            aria-label={t("ruleTypeLabel")}
            onValueChange={(value) => {
              if (value === "all" || value === "connect" || value === "forward") {
                setFilterType(value);
                setPage(1);
              }
            }}
          >
            <ToggleGroupItem value="all">{t("filterAll")}</ToggleGroupItem>
            <ToggleGroupItem value="connect">{t("typeConnect")}</ToggleGroupItem>
            <ToggleGroupItem value="forward">{t("typeForward")}</ToggleGroupItem>
          </ToggleGroup>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <InputGroup className="w-full @lg:w-64">
            <InputGroupAddon>
              <SearchIcon />
            </InputGroupAddon>
            <InputGroupInput
              aria-label={t("searchRules")}
              placeholder={t("searchRules")}
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
            />
          </InputGroup>
          <SmartCombobox
            className="@lg:w-52"
            options={instanceOptions}
            value={filterInstance}
            placeholder={t("filterInstancePlaceholder")}
            emptyText={t("commandEmpty")}
            onValueChange={(value) => {
              setFilterInstance(value);
              setPage(1);
            }}
            showClear
          />
          {hasFilters && (
            <Button variant="ghost" size="sm" onClick={reset}>
              {t("topologyClear")}
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent>
        {!rows.length ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <ArrowLeftRightIcon />
              </EmptyMedia>
              <EmptyTitle>{t("noRules")}</EmptyTitle>
              <EmptyDescription>{t("noRulesDesc")}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button onClick={onCreate}>
                <PlusIcon data-icon="inline-start" />
                {t("newRule")}
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <>
            <div className="hidden @3xl:block">
              <Table className="table-fixed">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-1/5">{lang === "zh" ? "规则 ID" : "Rule ID"}</TableHead>
                    <TableHead className="w-28">{t("ruleTypeLabel")}</TableHead>
                    <TableHead>{channels}</TableHead>
                    <TableHead className="hidden w-1/6 @4xl:table-cell">{filters}</TableHead>
                    <TableHead className="w-20 text-right">{t("hits")}</TableHead>
                    <TableHead className="w-20 text-right">{t("colAction")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((rule, index) => (
                    <TableRow key={rule.id || index}>
                      <TableCell>{name(rule)}</TableCell>
                      <TableCell>{direction(rule)}</TableCell>
                      <TableCell>
                        <RoutePath rule={rule} />
                      </TableCell>
                      <TableCell
                        className="hidden truncate text-xs text-muted-foreground @4xl:table-cell"
                        title={conditions(rule)}
                      >
                        {conditions(rule) || "—"}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {(byRule[rule.id ?? ""] ?? 0).toLocaleString()}
                      </TableCell>
                      <TableCell className="text-right">
                        <RuleMenu rule={rule} onAction={onAction} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <ul className="divide-y @3xl:hidden">
              {rows.map((rule, index) => (
                <li key={rule.id || index} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">{name(rule)}</div>
                    {direction(rule)}
                    <RuleMenu rule={rule} onAction={onAction} />
                  </div>
                  <RoutePath rule={rule} />
                  <div className="flex justify-between gap-2 text-xs text-muted-foreground">
                    <span className="truncate">{conditions(rule)}</span>
                    <span className="shrink-0 tabular-nums">
                      {t("hits")}: {(byRule[rule.id ?? ""] ?? 0).toLocaleString()}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </CardContent>
      {pageCount > 1 && (
        <CardFooter>
          <Pagination className="justify-end" aria-label={t("navRules")}>
            <PaginationContent>
              <PaginationItem>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label={lang === "zh" ? "上一页" : "Previous page"}
                  disabled={current === 1}
                  onClick={() => setPage(current - 1)}
                >
                  <ChevronLeftIcon />
                </Button>
              </PaginationItem>
              <PaginationItem className="px-3 text-sm tabular-nums" aria-live="polite">
                {current} / {pageCount}
              </PaginationItem>
              <PaginationItem>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label={lang === "zh" ? "下一页" : "Next page"}
                  disabled={current === pageCount}
                  onClick={() => setPage(current + 1)}
                >
                  <ChevronRightIcon />
                </Button>
              </PaginationItem>
            </PaginationContent>
          </Pagination>
        </CardFooter>
      )}
    </Card>
  );
}
