import {
  AlertCircleIcon,
  EyeIcon,
  PencilIcon,
  PuzzleIcon,
  RefreshCwIcon,
  RotateCwIcon,
  Trash2Icon,
  type LucideIcon,
} from "lucide-react";
import { PlatformIcon } from "@/components/platform-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useI18n } from "@/context/i18n-context";
import { originOf, statusLabel, statusOf, type RuntimeRecord } from "./records";
import type { RowActions } from "./runtime-actions";

function ActionButton({
  icon: Icon,
  label,
  disabled,
  loading,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  disabled?: boolean;
  loading?: boolean;
  onClick: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="pointer-coarse:size-11"
          aria-label={label}
          disabled={disabled}
          aria-busy={loading}
          onClick={onClick}
        >
          {loading ? <Spinner /> : <Icon />}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function RecordBadge({ row }: { row: RuntimeRecord }) {
  const { t } = useI18n();
  const value = statusOf(row);
  const variant = ["healthy", "ENABLED"].includes(value)
    ? "success"
    : ["unhealthy", "error", "ERROR"].includes(value)
      ? "destructive"
      : value === "degraded"
        ? "warning"
        : ["starting", "LOADED"].includes(value)
          ? "info"
          : "outline";
  return <Badge variant={variant}>{statusLabel(value, t)}</Badge>;
}

export function PluginToggle({
  row,
  actions,
}: {
  row: Extract<RuntimeRecord, { kind: "plugins" }>;
  actions: RowActions;
}) {
  const { lang } = useI18n();
  const { pending, run } = actions;
  return (
    <Switch
      aria-label={`${lang === "zh" ? "启用插件" : "Enable plugin"}: ${row.id}`}
      checked={row.status.state === "ENABLED"}
      disabled={!!pending}
      loading={pending?.kind === "plugins" && pending.id === row.id && pending.action !== "restart"}
      onCheckedChange={(on) => run({ kind: "plugins", id: row.id, action: on ? "enable" : "disable" })}
    />
  );
}

function RecordActions({ row, actions }: { row: RuntimeRecord; actions: RowActions }) {
  const { t } = useI18n();
  const { pending, edit, inspect, run } = actions;
  const { id, kind } = row;
  const current = pending?.kind === kind && pending.id === id ? pending.action : null;
  return (
    <div
      role="group"
      aria-label={`${t("colAction")}: ${id}`}
      className="flex flex-wrap justify-end gap-1"
    >
      <ActionButton label={t("colDetail")} icon={EyeIcon} onClick={() => inspect(row)} />
      {kind === "drivers" && (
        <>
          <ActionButton
            label={t("editConfig")}
            icon={PencilIcon}
            disabled={!!current}
            onClick={() => edit(id)}
          />
          <ActionButton
            label={t("reload")}
            icon={RefreshCwIcon}
            disabled={!!pending}
            loading={current === "reload"}
            onClick={() => run({ kind, id, action: "reload" })}
          />
        </>
      )}
      <ActionButton
        label={t("quickRestart")}
        icon={RotateCwIcon}
        disabled={!!pending}
        loading={current === "restart"}
        onClick={() => run({ kind, id, action: "restart" })}
      />
      {kind === "drivers" && (
        <ActionButton
          label={t("delete")}
          icon={Trash2Icon}
          disabled={!!pending}
          loading={current === "delete"}
          onClick={() => run({ kind, id, action: "delete", platform: row.status.platform })}
        />
      )}
    </div>
  );
}

export function RuntimeTable({ rows, actions }: { rows: RuntimeRecord[]; actions: RowActions }) {
  const { t, lang } = useI18n();
  const drivers = rows[0].kind === "drivers";
  const enable = lang === "zh" ? "启用" : "Enabled";
  return (
    <Table className="table-fixed @max-3xl:block" aria-label={t(drivers ? "tabDrivers" : "tabPlugins")}>
      <TableHeader className="@max-3xl:sr-only">
        <TableRow>
          <TableHead>{t(drivers ? "colInstance" : "tabPlugins")}</TableHead>
          <TableHead className="w-[16%]">{t(drivers ? "colPlatform" : "sourceLabel")}</TableHead>
          <TableHead className="w-[15%]">{t(drivers ? "colState" : "version")}</TableHead>
          <TableHead className="w-28">{t("colHealth")}</TableHead>
          <TableHead className="w-24 text-center">{drivers ? t("restarts") : enable}</TableHead>
          <TableHead className={drivers ? "w-44 text-right pointer-coarse:w-64" : "w-28 text-right"}>
            {t("colAction")}
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody className="@max-3xl:block">
        {rows.map((row) => (
          <TableRow
            key={row.id}
            className="@max-3xl:grid @max-3xl:grid-cols-[minmax(0,1fr)_auto] @max-3xl:items-center @max-3xl:gap-2 @max-3xl:py-3 @max-3xl:*:p-0"
          >
            <TableCell className="min-w-0 py-3">
              <div className="flex items-center gap-2.5">
                <div className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted">
                  {row.kind === "drivers" ? (
                    <PlatformIcon platform={row.status.platform} className="size-5" />
                  ) : (
                    <PuzzleIcon className="size-4" />
                  )}
                </div>
                <div className="flex min-w-0 flex-col items-start gap-0.5">
                  <button
                    type="button"
                    className="max-w-full cursor-pointer truncate font-medium hover:underline"
                    title={row.id}
                    onClick={() => actions.inspect(row)}
                  >
                    {row.id}
                  </button>
                  <span className="max-w-full truncate text-xs text-muted-foreground @3xl:hidden">
                    {originOf(row)}
                  </span>
                  {row.status.error && (
                    <button
                      type="button"
                      onClick={() => actions.inspect(row)}
                      className="flex max-w-full cursor-pointer items-center gap-1 text-xs text-destructive hover:underline"
                    >
                      <AlertCircleIcon className="size-3.5 shrink-0" />
                      <span className="truncate">
                        {t("errorDetails")}: {row.status.error}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            </TableCell>
            <TableCell className="truncate @max-3xl:hidden" title={originOf(row)}>
              {originOf(row)}
            </TableCell>
            <TableCell className="truncate text-xs text-muted-foreground @max-3xl:row-start-2">
              {row.kind === "drivers" ? row.status.state : `v${row.status.version}`}
            </TableCell>
            <TableCell className="@max-3xl:col-start-2 @max-3xl:row-start-1 @max-3xl:text-right">
              <RecordBadge row={row} />
            </TableCell>
            <TableCell className="text-center tabular-nums @max-3xl:text-right">
              <span className="mr-2 text-xs text-muted-foreground @3xl:hidden">
                {drivers ? t("restarts") : enable}
              </span>
              {row.kind === "drivers" ? (
                row.status.restart_count
              ) : (
                <PluginToggle row={row} actions={actions} />
              )}
            </TableCell>
            <TableCell className="@max-3xl:col-span-2">
              <RecordActions row={row} actions={actions} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
