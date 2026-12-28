import { useState, type ReactNode } from "react";
import { ChevronLeftIcon, ChevronRightIcon, SearchIcon, XIcon } from "lucide-react";
import { DetailSections } from "@/components/common/DetailSections";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { CardFooter } from "@/components/ui/card";
import { Empty, EmptyContent, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Pagination, PaginationContent, PaginationItem } from "@/components/ui/pagination";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/context/i18n-context";

export function SearchRecords({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useI18n();
  return (
    <InputGroup className="min-w-0 sm:w-64">
      <InputGroupAddon>
        <SearchIcon />
      </InputGroupAddon>
      <InputGroupInput
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {value && (
        <InputGroupAddon align="inline-end">
          <InputGroupButton size="icon-sm" aria-label={t("topologyClear")} onClick={() => onChange("")}>
            <XIcon />
          </InputGroupButton>
        </InputGroupAddon>
      )}
    </InputGroup>
  );
}

export function RecordStatus({
  empty,
  onReset,
  loading,
  error,
}: {
  empty: string;
  onReset?: () => void;
  loading?: boolean;
  error?: string;
}) {
  const { t } = useI18n();
  if (loading)
    return (
      <div className="flex flex-col gap-2" role="status" aria-label={t("loading")}>
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-12" />
        ))}
      </div>
    );
  if (error)
    return (
      <Alert variant="destructive">
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>{empty}</EmptyTitle>
      </EmptyHeader>
      {onReset && (
        <EmptyContent>
          <Button size="sm" variant="outline" onClick={onReset}>
            {t("topologyClear")}
          </Button>
        </EmptyContent>
      )}
    </Empty>
  );
}

const PAGE_SIZE = 15;

export function useRecordPage<T>(records: T[], pageSize = PAGE_SIZE) {
  const { lang } = useI18n();
  const [page, setPage] = useState(1);
  const pages = Math.ceil(records.length / pageSize);
  const current = Math.min(page, Math.max(1, pages));
  const start = (current - 1) * pageSize;
  const footer = pages > 1 && (
    <CardFooter>
      <Pagination className="justify-between" aria-label={lang === "zh" ? "分页" : "Pagination"}>
        <span className="text-xs text-muted-foreground tabular-nums">
          {start + 1}–{Math.min(start + pageSize, records.length)} / {records.length}
        </span>
        <PaginationContent>
          <PaginationItem>
            <Button
              variant="ghost"
              size="icon"
              className="pointer-coarse:size-11"
              aria-label={lang === "zh" ? "上一页" : "Previous page"}
              disabled={current === 1}
              onClick={() => setPage(current - 1)}
            >
              <ChevronLeftIcon />
            </Button>
          </PaginationItem>
          <PaginationItem className="px-2 text-sm tabular-nums" aria-live="polite">
            {current} / {pages}
          </PaginationItem>
          <PaginationItem>
            <Button
              variant="ghost"
              size="icon"
              className="pointer-coarse:size-11"
              aria-label={lang === "zh" ? "下一页" : "Next page"}
              disabled={current === pages}
              onClick={() => setPage(current + 1)}
            >
              <ChevronRightIcon />
            </Button>
          </PaginationItem>
        </PaginationContent>
      </Pagination>
    </CardFooter>
  );
  return { visible: records.slice(start, start + pageSize), footer, resetPage: () => setPage(1) };
}

export function RecordSheet({
  title,
  summary,
  fields,
  onClose,
  children,
}: {
  title: string;
  summary: string;
  fields: Record<string, string | number>;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent size="lg">
        <SheetHeader className="pr-12">
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription className="line-clamp-2 [overflow-wrap:anywhere]">
            {summary}
          </SheetDescription>
        </SheetHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pt-1 pb-6 [overflow-wrap:anywhere] *:shrink-0">
          <div className="[&_.truncate]:overflow-visible [&_.truncate]:whitespace-normal">
            <DetailSections
              sections={[{ id: "meta", title: t("colDetail"), kind: "kv_grid", data: fields }]}
            />
          </div>
          {children}
        </div>
      </SheetContent>
    </Sheet>
  );
}
