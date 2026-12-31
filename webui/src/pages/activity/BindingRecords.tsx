import { useState } from "react";
import { InfoIcon, UnlinkIcon } from "lucide-react";
import { toast } from "sonner";
import { DocsLinkButton } from "@/components/config-help";
import { SmartCombobox } from "@/components/smart-combobox";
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
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TabsContent } from "@/components/ui/tabs";
import { useAppData } from "@/context/app-data-context";
import { useI18n } from "@/context/i18n-context";
import { api } from "@/lib/api";
import type { BindingGroup } from "@/lib/types";
import { RecordStatus, SearchRecords, useRecordPage } from "./RecordTools";

interface BindingRecordsProps {
  rows: BindingGroup[];
  query: string;
  setQuery: (next: string) => void;
  refresh: () => void;
  loading: boolean;
  error: string;
}

function BindingGuide() {
  const { t } = useI18n();
  const { data } = useAppData();
  const global = data.config.global as Record<string, unknown> | undefined;
  return (
    <Alert variant="info" role="note">
      <InfoIcon />
      <AlertTitle>{t("bindingsInfoTitle")}</AlertTitle>
      <AlertDescription className="[overflow-wrap:anywhere]">
        <p>
          <code className="font-mono">/{String(global?.command_prefix ?? "nb")} bind</code>{" "}
          {t("bindingsInfoSuffix")}
        </p>
      </AlertDescription>
    </Alert>
  );
}

function AddBinding({ refresh }: { refresh: () => void }) {
  const { t } = useI18n();
  const { data } = useAppData();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [instances, setInstances] = useState(["", ""]);
  const options = Object.keys(data.drivers).sort();
  const title = t("addBinding");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const accounts = instances.map((instance_id, index) => ({
      instance_id,
      platform_user_id: String(form.get(`user-${index}`) ?? "").trim(),
    }));
    setBusy(true);
    try {
      await api.addBinding(accounts[0], accounts[1]);
      setOpen(false);
      toast.success(t("bindingDone"));
      refresh();
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      const errors: Record<string, string> = {
        "Select two different instances": "bindingConflictInstances",
        "Accounts are already linked to each other": "bindingConflictLinked",
        "Both accounts are already linked to other groups": "bindingConflictBound",
        "The group already has an account on that instance": "bindingConflictOccupied",
        "Account already bound": "bindingConflictBound",
        "Unknown instance": "bindingUnknownInstance",
      };
      toast.error(t(errors[message] ?? "actionFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => {
      if (busy) return;
      if (next) setInstances(["", ""]);
      setOpen(next);
    }}>
      <DialogTrigger asChild><Button size="sm">{title}</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{t("bindingAddDesc")}</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={submit}>
          {instances.map((instance, index) => (
            <fieldset key={index} disabled={busy} className="min-w-0">
              <legend className="mb-2 text-sm">{t("bindingAccount")} {index + 1}</legend>
              <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                <SmartCombobox value={instance} placeholder={t("colInstance")}
                  options={options.filter((id) => id !== instances[1 - index]).map((id) => ({ value: id, label: id }))}
                  onValueChange={(next) => setInstances(instances.map((id, pos) => pos === index ? next : id))} />
                <Input required pattern=".*\S.*" name={`user-${index}`} aria-label={t("bindingUserId")} placeholder={t("bindingUserId")} />
              </div>
            </fieldset>
          ))}
          <DialogFooter>
            <Button type="submit" disabled={busy || instances.includes("")}>
              {busy && <Spinner data-icon="inline-start" />}{title}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AccountsTable({ groups, refresh }: { groups: BindingGroup[]; refresh: () => void }) {
  const { t, lang } = useI18n();
  const [target, setTarget] = useState<BindingGroup["members"][number] | null>(null);
  const [busy, setBusy] = useState(false);
  const globalLabel = lang === "zh" ? "全局 ID" : "Global ID";

  async function confirmUnbind() {
    if (!target || busy) return;
    setBusy(true);
    try {
      await api.deleteBinding(target.instance_id, target.platform_user_id);
      setTarget(null);
      toast.success(t("unbindDone"));
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("actionFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Table className="table-fixed">
        <TableHeader>
          <TableRow>
            <TableHead className="hidden sm:table-cell">{globalLabel}</TableHead>
            <TableHead className="hidden md:table-cell">{t("colInstance")}</TableHead>
            <TableHead>{lang === "zh" ? "平台账号" : "Platform account"}</TableHead>
            <TableHead className="w-24 text-right">{t("colAction")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {groups.map(({ global_user_id, members }) =>
            members.map((member, index) => (
              <TableRow key={`${global_user_id}:${member.instance_id}:${member.platform_user_id}`}>
                {!index && (
                  <TableCell
                    rowSpan={members.length}
                    className="hidden font-mono text-xs whitespace-normal [overflow-wrap:anywhere] sm:table-cell"
                  >
                    {global_user_id}
                  </TableCell>
                )}
                <TableCell className="hidden md:table-cell">
                  <Badge variant="outline" className="max-w-full">
                    <span className="truncate">{member.instance_id}</span>
                  </Badge>
                </TableCell>
                <TableCell className="whitespace-normal [overflow-wrap:anywhere]">
                  <div className="flex flex-wrap items-center gap-1 font-medium">
                    <Badge variant="outline" className="max-w-full md:hidden">
                      <span className="truncate">{member.instance_id}</span>
                    </Badge>
                    {member.display_name || member.platform_user_id}
                  </div>
                  {member.display_name && (
                    <div className="font-mono text-xs text-muted-foreground">
                      {member.platform_user_id}
                    </div>
                  )}
                  <div className="mt-1 text-xs text-muted-foreground sm:hidden">
                    {globalLabel}: {global_user_id}
                  </div>
                </TableCell>
                <TableCell className="text-right">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="pointer-coarse:min-h-11"
                    onClick={() => setTarget(member)}
                    aria-label={`${t("unbind")} ${member.instance_id} ${member.platform_user_id}`}
                  >
                    <UnlinkIcon data-icon="inline-start" />
                    {t("unbind")}
                  </Button>
                </TableCell>
              </TableRow>
            )),
          )}
        </TableBody>
      </Table>
      <AlertDialog
        open={Boolean(target)}
        onOpenChange={(open) => {
          if (!open && !busy) setTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("unbindTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("unbindBody")}
              <code className="mt-2 block text-xs [overflow-wrap:anywhere]">
                {target?.instance_id} / {target?.platform_user_id}
              </code>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={busy}
              onClick={(event) => {
                event.preventDefault();
                void confirmUnbind();
              }}
            >
              {busy && <Spinner data-icon="inline-start" />}
              {t("unbind")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export function BindingRecords({ rows, loading, error, query, setQuery, refresh }: BindingRecordsProps) {
  const { t } = useI18n();
  const [instance, setInstance] = useState("");
  const instances = [
    ...new Set(rows.flatMap((group) => group.members.map((m) => m.instance_id))),
  ].sort();
  const groups = instance
    ? rows.filter((group) => group.members.some((m) => m.instance_id === instance))
    : rows;
  const { visible, footer, resetPage } = useRecordPage(groups);
  function reset() {
    setQuery("");
    setInstance("");
    resetPage();
  }
  return (
    <TabsContent value="bindings" className="flex min-w-0 flex-col gap-4">
      <Card aria-busy={loading}>
        <CardHeader className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="tabular-nums">
              {t("tabBindings")} ({groups.length})
            </CardTitle>
            <div className="flex gap-2">
              <AddBinding refresh={refresh} />
              <DocsLinkButton slug="user-commands" size="sm" />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <SearchRecords
              label={t("searchBindings")}
              value={query}
              onChange={(next) => {
                setQuery(next);
                resetPage();
              }}
            />
            <SmartCombobox
              className="sm:w-44"
              value={instance}
              showClear
              placeholder={t("filterInstancePlaceholder")}
              options={[
                { value: "", label: t("allInstances") },
                ...instances.map((id) => ({ value: id, label: id })),
              ]}
              onValueChange={(next) => {
                setInstance(next);
                resetPage();
              }}
            />
          </div>
        </CardHeader>
        <CardContent>
          {loading || error || !visible.length ? (
            <RecordStatus
              empty={t("noBindings")}
              loading={loading}
              error={error}
              onReset={query || instance ? reset : undefined}
            />
          ) : (
            <AccountsTable groups={visible} refresh={refresh} />
          )}
        </CardContent>
        {!loading && !error && footer}
      </Card>
      <BindingGuide />
    </TabsContent>
  );
}
