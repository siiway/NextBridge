import { useState } from "react";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CpuIcon,
  InfoIcon,
  PlusIcon,
  PuzzleIcon,
  SearchIcon,
  XIcon,
} from "lucide-react";
import { SmartCombobox } from "@/components/smart-combobox";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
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
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Pagination, PaginationContent, PaginationItem } from "@/components/ui/pagination";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useI18n } from "@/context/i18n-context";
import type { RuntimeTab } from "@/lib/types";
import { matches, originOf, statusLabel, statusOf, type RuntimeRecord } from "./records";
import type { RowActions } from "./runtime-actions";
import { RuntimeTable } from "./runtime-table";

const PAGE_SIZE = 12;
const initial = { query: "", origin: "all", state: "all", page: 1 };

interface Props {
  tab: RuntimeTab;
  onTabChange: (tab: RuntimeTab) => void;
  counts: Record<RuntimeTab, number>;
  records: RuntimeRecord[];
  actions: RowActions;
  onCreate: () => void;
}

export function RuntimeList({ tab, counts, onTabChange, records, actions, onCreate }: Props) {
  const { t, lang } = useI18n();
  const drivers = tab === "drivers";
  const [filters, setFilters] = useState({ drivers: initial, plugins: initial });
  const filter = filters[tab];
  function update(change: Partial<typeof initial>) {
    setFilters((prev) => ({ ...prev, [tab]: { ...prev[tab], page: 1, ...change } }));
  }
  const originLabel = drivers ? (lang === "zh" ? "全部平台" : "All platforms") : t("allSources");
  const stateLabel = lang === "zh" ? "全部状态" : "All statuses";
  // A live update may remove the last row of the selected status or platform.
  const origins = new Set(records.map(originOf));
  const statuses = new Set(records.map(statusOf));
  if (filter.origin !== "all") origins.add(filter.origin.slice("origin:".length));
  if (filter.state !== "all") statuses.add(filter.state.slice("status:".length));
  const filtered = records.filter(
    (row) =>
      (filter.origin === "all" || filter.origin === `origin:${originOf(row)}`) &&
      (filter.state === "all" || filter.state === `status:${statusOf(row)}`) &&
      matches(row, filter.query, t),
  );
  const pages = Math.ceil(filtered.length / PAGE_SIZE);
  const page = Math.min(filter.page, pages);
  const active = filter.query || filter.origin !== "all" || filter.state !== "all";
  const reset = (
    <Button variant="ghost" size="sm" onClick={() => update(initial)}>
      <XIcon data-icon="inline-start" />
      {t("topologyClear")}
    </Button>
  );

  return (
    <Card className="@container min-w-0">
      <CardHeader className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle className="tabular-nums" aria-live="polite">
            {t(drivers ? "commandDrivers" : "pluginsSectionTitle")} ({filtered.length})
          </CardTitle>
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={tab}
            aria-label={t("navRuntime")}
            className="max-w-full flex-wrap"
            onValueChange={(next) => {
              if (next === "drivers" || next === "plugins") onTabChange(next);
            }}
          >
            <ToggleGroupItem value="drivers">
              <CpuIcon data-icon="inline-start" />
              {t("tabDrivers")} {counts.drivers}
            </ToggleGroupItem>
            <ToggleGroupItem value="plugins">
              <PuzzleIcon data-icon="inline-start" />
              {t("tabPlugins")} {counts.plugins}
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <InputGroup className="w-full @2xl:w-64">
            <InputGroupAddon>
              <SearchIcon />
            </InputGroupAddon>
            <InputGroupInput
              aria-label={t("searchRuntime")}
              placeholder={t("searchRuntime")}
              value={filter.query}
              onChange={(event) => update({ query: event.target.value })}
            />
            {filter.query && (
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  size="icon-xs"
                  aria-label={lang === "zh" ? "清除搜索" : "Clear search"}
                  onClick={() => update({ query: "" })}
                >
                  <XIcon />
                </InputGroupButton>
              </InputGroupAddon>
            )}
          </InputGroup>
          <SmartCombobox
            className="min-w-28 flex-1 @2xl:w-44 @2xl:flex-none"
            value={filter.origin}
            onValueChange={(origin) => update({ origin })}
            placeholder={originLabel}
            ariaLabel={t(drivers ? "platformLabel" : "sourceLabel")}
            options={[
              { value: "all", label: originLabel },
              ...[...origins].sort().map((label) => ({ value: `origin:${label}`, label })),
            ]}
          />
          <Select value={filter.state} onValueChange={(state) => update({ state })}>
            <SelectTrigger
              className="min-w-28 flex-1 @2xl:w-36 @2xl:flex-none"
              aria-label={t("colHealth")}
            >
              <SelectValue placeholder={stateLabel} />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="all">{stateLabel}</SelectItem>
                {[...statuses].map((s) => (
                  <SelectItem key={s} value={`status:${s}`}>
                    {statusLabel(s, t)}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          {active && filtered.length > 0 && reset}
        </div>
      </CardHeader>
      <CardContent className="flex min-w-0 flex-col gap-4">
        {!drivers && (
          <Alert variant="info">
            <InfoIcon />
            <AlertTitle>{t("pluginInfoTitle")}</AlertTitle>
            <AlertDescription>{t("pluginInfoDesc")}</AlertDescription>
          </Alert>
        )}
        {filtered.length ? (
          <RuntimeTable
            rows={filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)}
            actions={actions}
          />
        ) : (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                {active ? <SearchIcon /> : drivers ? <CpuIcon /> : <PuzzleIcon />}
              </EmptyMedia>
              <EmptyTitle>{t(active ? "commandEmpty" : drivers ? "noDrivers" : "noPlugins")}</EmptyTitle>
              {!active && (
                <EmptyDescription>{t(drivers ? "noDriversDesc" : "noPluginsDesc")}</EmptyDescription>
              )}
            </EmptyHeader>
            {(active || drivers) && (
              <EmptyContent>
                {active ? (
                  reset
                ) : (
                  <Button onClick={onCreate}>
                    <PlusIcon data-icon="inline-start" />
                    {t("addDriver")}
                  </Button>
                )}
              </EmptyContent>
            )}
          </Empty>
        )}
      </CardContent>
      {pages > 1 && (
        <CardFooter>
          <Pagination className="justify-end" aria-label={lang === "zh" ? "分页" : "Pagination"}>
            <PaginationContent>
              <PaginationItem>
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={page <= 1}
                  onClick={() => update({ page: page - 1 })}
                  aria-label={lang === "zh" ? "上一页" : "Previous page"}
                >
                  <ChevronLeftIcon />
                </Button>
              </PaginationItem>
              <PaginationItem className="px-2 tabular-nums" aria-live="polite">
                {page} / {pages}
              </PaginationItem>
              <PaginationItem>
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={page >= pages}
                  onClick={() => update({ page: page + 1 })}
                  aria-label={lang === "zh" ? "下一页" : "Next page"}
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
