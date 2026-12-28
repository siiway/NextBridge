import * as React from "react";
import {
  AlertCircleIcon,
  CpuIcon,
  InfoIcon,
  PencilIcon,
  PlusIcon,
  PuzzleIcon,
  RefreshCwIcon,
  RotateCwIcon,
  SearchIcon,
  Trash2Icon,
} from "lucide-react";
import { toast } from "sonner";
import {
  DocsLinkButton,
  HealthBadge,
  PluginStateBadge,
} from "@/components/config-help";
import { DriverEditorSheet } from "@/components/driver-editor-sheet";
import { PlatformIcon } from "@/components/platform-icon";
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
  Field,
  FieldLabel,
} from "@/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useAppData } from "@/context/app-data-context";
import { useI18n } from "@/context/i18n-context";
import { api, ApiError } from "@/lib/api";

export function RuntimeView({
  focusDriverId,
  initialAddDriver,
  onClearTriggers,
  activeTab,
  onTabChange,
}: {
  focusDriverId: string;
  initialAddDriver: boolean;
  onClearTriggers: () => void;
  activeTab?: "drivers" | "plugins";
  onTabChange?: (next: "drivers" | "plugins") => void;
}) {
  const { t } = useI18n();
  const { data, refreshAll } = useAppData();

  const [localTab, setLocalTab] = React.useState<"drivers" | "plugins">("drivers");
  const tab = activeTab ?? localTab;
  const setTab = React.useCallback(
    (next: "drivers" | "plugins") => {
      if (onTabChange) onTabChange(next);
      else setLocalTab(next);
    },
    [onTabChange],
  );
  const [search, setSearch] = React.useState("");
  const [busyKey, setBusyKey] = React.useState("");

  const [editorOpen, setEditorOpen] = React.useState(false);
  const [editorIsNew, setEditorIsNew] = React.useState(true);
  const [editorPlatform, setEditorPlatform] = React.useState("");
  const [editorInstId, setEditorInstId] = React.useState("");
  const [editorInitial, setEditorInitial] =
    React.useState<Record<string, unknown> | null>(null);

  const [deleteTarget, setDeleteTarget] = React.useState<{
    platform: string;
    instanceId: string;
  } | null>(null);

  const [forceDisablePlugin, setForceDisablePlugin] = React.useState<{
    name: string;
    message: string;
  } | null>(null);

  const openEditDriver = React.useCallback(
    (instId: string) => {
      const st = data.drivers[instId];
      if (!st) return;
      const platMap = data.config[st.platform] as
        | Record<string, Record<string, unknown>>
        | undefined;
      setTab("drivers");
      setEditorIsNew(false);
      setEditorPlatform(st.platform);
      setEditorInstId(instId);
      setEditorInitial(platMap?.[instId] || {});
      setEditorOpen(true);
    },
    [data.drivers, data.config, setTab],
  );

  React.useEffect(() => {
    if (focusDriverId) {
      openEditDriver(focusDriverId);
      onClearTriggers();
    } else if (initialAddDriver) {
      setTab("drivers");
      setEditorIsNew(true);
      setEditorPlatform(data.platforms[0]?.platform || "qq");
      setEditorInstId("");
      setEditorInitial({});
      setEditorOpen(true);
      onClearTriggers();
    }
  }, [focusDriverId, initialAddDriver, data.platforms, openEditDriver, onClearTriggers, setTab]);

  const q = search.trim().toLowerCase();
  const drivers = Object.entries(data.drivers).filter(
    ([id, st]) => !q || `${id} ${st.platform} ${st.state}`.toLowerCase().includes(q),
  );
  const plugins = Object.entries(data.plugins).filter(
    ([name, st]) => !q || `${name} ${st.source} ${st.state}`.toLowerCase().includes(q),
  );

  async function runDriverAction(id: string, action: "restart" | "reload") {
    setBusyKey(`${id}:${action}`);
    try {
      if (action === "restart") {
        await api.restartDriver(id);
        toast.success(`${t("driverRestarted")}: ${id}`);
      } else {
        await api.reloadDriver(id);
        toast.success(`${t("driverReloaded")}: ${id}`);
      }
      await refreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("actionFailed"));
    } finally {
      setBusyKey("");
    }
  }

  async function runPluginAction(
    name: string,
    action: "enable" | "disable" | "restart",
    force = false,
  ) {
    setBusyKey(`plugin:${name}`);
    try {
      await api.pluginAction(name, action, force);
      toast.success(
        `${
          action === "enable"
            ? t("pluginEnabledToast")
            : action === "disable"
              ? t("pluginDisabledToast")
              : t("pluginRestartedToast")
        }: ${name}`,
      );
      await refreshAll();
    } catch (err) {
      if (action === "disable" && !force && err instanceof ApiError && err.status === 409) {
        setForceDisablePlugin({ name, message: err.message });
      } else {
        toast.error(err instanceof Error ? err.message : t("actionFailed"));
      }
    } finally {
      setBusyKey("");
    }
  }

  async function confirmDeleteDriver() {
    if (!deleteTarget) return;
    const { platform, instanceId } = deleteTarget;
    setDeleteTarget(null);
    try {
      await api.deleteDriver(platform, instanceId);
      toast.success(`${t("driverDeleted")}: ${instanceId}`);
      await refreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("actionFailed"));
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">{t("navRuntime")}</h1>
          <p className="text-sm text-muted-foreground">{t("runtimeDesc")}</p>
        </div>
        <div className="flex items-center gap-2">
          <DocsLinkButton slug={tab === "drivers" ? "drivers/" : "plugins"} />
          {tab === "drivers" && (
            <Button
              onClick={() => {
                setEditorIsNew(true);
                setEditorPlatform(data.platforms[0]?.platform || "qq");
                setEditorInstId("");
                setEditorInitial({});
                setEditorOpen(true);
              }}
            >
              <PlusIcon data-icon="inline-start" />
              {t("addDriver")}
            </Button>
          )}
        </div>
      </div>

      <Tabs
        value={tab}
        onValueChange={(v) => {
          if (v === "drivers" || v === "plugins") setTab(v);
        }}
        className="gap-5"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <TabsList>
            <TabsTrigger value="drivers">
              <CpuIcon data-icon="inline-start" />
              <span>{t("tabDrivers")}</span>
              <Badge variant="secondary" className="ml-1 font-mono text-[11px] tabular-nums">
                {Object.keys(data.drivers).length}
              </Badge>
            </TabsTrigger>
            <TabsTrigger value="plugins">
              <PuzzleIcon data-icon="inline-start" />
              <span>{t("tabPlugins")}</span>
              <Badge variant="secondary" className="ml-1 font-mono text-[11px] tabular-nums">
                {Object.keys(data.plugins).length}
              </Badge>
            </TabsTrigger>
          </TabsList>

          <InputGroup className="w-full sm:w-64">
            <InputGroupAddon>
              <SearchIcon />
            </InputGroupAddon>
            <InputGroupInput
              aria-label={t("searchRuntime")}
              placeholder={t("searchRuntime")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </InputGroup>
        </div>

        <TabsContent value="drivers">
          {drivers.length === 0 ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <CpuIcon />
                </EmptyMedia>
                <EmptyTitle>{t("noDrivers")}</EmptyTitle>
                <EmptyDescription>{t("noDriversDesc")}</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button
                  onClick={() => {
                    setEditorIsNew(true);
                    setEditorPlatform(data.platforms[0]?.platform || "qq");
                    setEditorInstId("");
                    setEditorInitial({});
                    setEditorOpen(true);
                  }}
                >
                  <PlusIcon data-icon="inline-start" />
                  {t("addDriver")}
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))] gap-4">
              {drivers.map(([id, st]) => {
                const pInfo = data.platforms.find((p) => p.platform === st.platform);
                return (
                  <Card key={id} className="flex flex-col">
                    <CardHeader>
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-muted/40">
                          <PlatformIcon platform={st.platform} className="size-5" />
                        </div>
                        <div className="min-w-0">
                          <CardTitle className="truncate font-mono text-sm">
                            {id}
                          </CardTitle>
                          <CardDescription className="truncate text-xs">
                            {st.platform} · {st.state}
                          </CardDescription>
                        </div>
                      </div>
                      <CardAction>
                        <HealthBadge health={st.health} />
                      </CardAction>
                    </CardHeader>

                    <CardContent className="flex flex-1 flex-col gap-3">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                        <span>
                          {t("restarts")}:{" "}
                          <span className="font-mono font-medium text-foreground tabular-nums">
                            {st.restart_count}
                          </span>
                        </span>
                        {pInfo?.capabilities.slice(0, 4).map((cap) => (
                          <Badge key={cap} variant="outline" className="text-[10px] font-normal">
                            {cap}
                          </Badge>
                        ))}
                      </div>

                      {st.error && (
                        <Alert variant="destructive" className="py-2">
                          <AlertCircleIcon />
                          <AlertDescription className="break-all font-mono text-xs">
                            {st.error}
                          </AlertDescription>
                        </Alert>
                      )}
                    </CardContent>

                    <CardFooter className="flex flex-wrap items-center gap-1.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => openEditDriver(id)}
                      >
                        <PencilIcon data-icon="inline-start" />
                        {t("editConfig")}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busyKey === `${id}:reload`}
                        onClick={() => void runDriverAction(id, "reload")}
                      >
                        {busyKey === `${id}:reload` ? (
                          <Spinner data-icon="inline-start" />
                        ) : (
                          <RefreshCwIcon data-icon="inline-start" />
                        )}
                        {t("reload")}
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={busyKey === `${id}:restart`}
                        onClick={() => void runDriverAction(id, "restart")}
                      >
                        {busyKey === `${id}:restart` ? (
                          <Spinner data-icon="inline-start" />
                        ) : (
                          <RotateCwIcon data-icon="inline-start" />
                        )}
                        {t("quickRestart")}
                      </Button>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className="ml-auto text-muted-foreground hover:text-destructive"
                            aria-label={t("delete")}
                            onClick={() =>
                              setDeleteTarget({ platform: st.platform, instanceId: id })
                            }
                          >
                            <Trash2Icon />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>{t("delete")}</TooltipContent>
                      </Tooltip>
                    </CardFooter>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>

        <TabsContent value="plugins" className="flex flex-col gap-4">
          <Alert>
            <InfoIcon />
            <AlertTitle>{t("pluginInfoTitle")}</AlertTitle>
            <AlertDescription>{t("pluginInfoDesc")}</AlertDescription>
          </Alert>

          {plugins.length === 0 ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <PuzzleIcon />
                </EmptyMedia>
                <EmptyTitle>{t("noPlugins")}</EmptyTitle>
                <EmptyDescription>{t("noPluginsDesc")}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))] gap-4">
              {plugins.map(([name, st]) => {
                const isEnabled = st.state === "ENABLED";
                const busy = busyKey === `plugin:${name}`;
                return (
                  <Card key={name} className="flex flex-col">
                    <CardHeader>
                      <div className="min-w-0">
                        <CardTitle className="truncate font-mono text-sm">
                          {name}
                        </CardTitle>
                        <CardDescription className="truncate text-xs">
                          v{st.version} · {t("sourceLabel")}: {st.source}
                        </CardDescription>
                      </div>
                      <CardAction>
                        <PluginStateBadge state={st.state} />
                      </CardAction>
                    </CardHeader>

                    {st.error && (
                      <CardContent>
                        <Alert variant="destructive" className="py-2">
                          <AlertCircleIcon />
                          <AlertDescription className="break-all font-mono text-xs">
                            {st.error}
                          </AlertDescription>
                        </Alert>
                      </CardContent>
                    )}

                    <CardFooter className="mt-auto flex flex-wrap items-center justify-between gap-2">
                      <Field orientation="horizontal" className="w-auto">
                        <Switch
                          id={`plugin-switch-${name}`}
                          checked={isEnabled}
                          disabled={busy}
                          onCheckedChange={(checked) =>
                            void runPluginAction(name, checked ? "enable" : "disable")
                          }
                        />
                        <FieldLabel
                          htmlFor={`plugin-switch-${name}`}
                          className="text-xs font-normal"
                        >
                          {isEnabled ? t("stateEnabled") : t("stateDisabled")}
                        </FieldLabel>
                      </Field>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        onClick={() => void runPluginAction(name, "restart")}
                      >
                        {busy ? (
                          <Spinner data-icon="inline-start" />
                        ) : (
                          <RotateCwIcon data-icon="inline-start" />
                        )}
                        {t("quickRestart")}
                      </Button>
                    </CardFooter>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <DriverEditorSheet
        open={editorOpen}
        isNew={editorIsNew}
        platform={editorPlatform}
        instanceId={editorInstId}
        initialConfig={editorInitial}
        configSha={data.configSha}
        configFormat={data.configFormat}
        platforms={data.platforms}
        onOpenChange={setEditorOpen}
        onSaved={refreshAll}
      />

      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteDriverTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("deleteDriverBody")}
              {deleteTarget && (
                <span className="mt-2 block font-mono text-xs text-foreground">
                  {deleteTarget.platform}.{deleteTarget.instanceId}
                </span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => void confirmDeleteDriver()}
            >
              {t("confirmDelete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={Boolean(forceDisablePlugin)}
        onOpenChange={(open) => {
          if (!open) setForceDisablePlugin(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("pluginForceTitle")}</AlertDialogTitle>
            <AlertDialogDescription className="flex flex-col gap-2">
              <span>{t("pluginForceBody")}</span>
              {forceDisablePlugin?.message && (
                <span className="rounded border bg-muted p-2 font-mono text-xs text-foreground">
                  {forceDisablePlugin.message}
                </span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (forceDisablePlugin) {
                  const name = forceDisablePlugin.name;
                  setForceDisablePlugin(null);
                  void runPluginAction(name, "disable", true);
                }
              }}
            >
              {t("forceDisable")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
