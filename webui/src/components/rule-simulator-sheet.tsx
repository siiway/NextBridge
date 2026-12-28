import * as React from "react";
import {
  AlertCircleIcon,
  CheckCircle2Icon,
  FlaskConicalIcon,
  PlayIcon,
  XCircleIcon,
} from "lucide-react";
import { PlatformIcon } from "@/components/platform-icon";
import { SmartCombobox, type SmartComboOption } from "@/components/smart-combobox";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Field,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Item, ItemContent } from "@/components/ui/item";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/context/i18n-context";
import { api } from "@/lib/api";
import type {
  DriverStatus,
  PlatformInfo,
  RuleObject,
  SimulationResult,
} from "@/lib/types";

export function RuleSimulatorSheet({
  open,
  drivers,
  platforms,
  rules,
  onOpenChange,
}: {
  open: boolean;
  drivers: Record<string, DriverStatus>;
  platforms: PlatformInfo[];
  rules: RuleObject[];
  onOpenChange: (open: boolean) => void;
}) {
  const { lang, t } = useI18n();
  const [instanceId, setInstanceId] = React.useState("");
  const [channelKey, setChannelKey] = React.useState("group_id");
  const [channelValue, setChannelValue] = React.useState("");
  const [user, setUser] = React.useState("Alice");
  const [userId, setUserId] = React.useState("10001");
  const [text, setText] = React.useState("deploy v0.4 check bridge");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [result, setResult] = React.useState<SimulationResult | null>(null);

  const instanceOptions = React.useMemo<SmartComboOption[]>(
    () =>
      Object.entries(drivers).map(([id, st]) => ({
        value: id,
        label: id,
        description: st.platform,
        badge: st.health,
        icon: <PlatformIcon platform={st.platform} className="size-4" />,
      })),
    [drivers],
  );

  const prefillOptions = React.useMemo<SmartComboOption[]>(() => {
    const out: SmartComboOption[] = [];
    const seen = new Set<string>();
    for (const r of rules) {
      const map = r.type === "connect" ? r.channels : r.from;
      for (const [instId, entry] of Object.entries(map || {})) {
        if (!entry || typeof entry !== "object") continue;
        const kv = Object.entries(entry).find(([k]) => k !== "msg");
        if (!kv) continue;
        const sig = JSON.stringify([instId, kv[0], String(kv[1])]);
        if (seen.has(sig)) continue;
        seen.add(sig);
        out.push({
          value: sig,
          label: `${instId} · ${kv[0]}=${String(kv[1])}`,
          description: r.id ? String(r.id) : r.type || "forward",
        });
      }
    }
    return out;
  }, [rules]);

  const prefillForInstance = React.useCallback(
    (instId: string) => {
      for (const r of rules) {
        const map = r.type === "connect" ? r.channels : r.from;
        const entry = map?.[instId];
        if (entry && typeof entry === "object") {
          const kv = Object.entries(entry).find(([k]) => k !== "msg");
          if (kv) {
            setChannelKey(kv[0]);
            setChannelValue(String(kv[1]));
            return;
          }
        }
      }
      const plat = drivers[instId]?.platform;
      const info = platforms.find((p) => p.platform === plat);
      if (info?.channel_fields.length) {
        setChannelKey(info.channel_fields[0].key);
        setChannelValue(info.channel_fields[0].placeholder);
      }
    },
    [rules, drivers, platforms],
  );

  React.useEffect(() => {
    if (open && !instanceId) {
      const firstId = Object.keys(drivers)[0] || "";
      setInstanceId(firstId);
      if (firstId) prefillForInstance(firstId);
    }
  }, [open, instanceId, drivers, prefillForInstance]);

  async function runSimulation() {
    setError("");
    setBusy(true);
    try {
      const channel: Record<string, string> = {};
      if (channelKey.trim()) channel[channelKey.trim()] = channelValue.trim();
      const res = await api.testRules({
        instance_id: instanceId,
        platform: drivers[instanceId]?.platform,
        channel,
        user,
        user_id: userId,
        text,
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("actionFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent size="md" className="gap-0">
        <SheetHeader className="shrink-0 border-b pr-12 sm:pl-6">
          <SheetTitle className="flex items-center gap-2">
            <FlaskConicalIcon className="size-4" />
            {t("simTitle")}
          </SheetTitle>
          <SheetDescription>{t("simDesc")}</SheetDescription>
        </SheetHeader>

        <div className="nb-scroll-stable min-h-0 flex flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-4 py-5 [overflow-wrap:anywhere] sm:px-6">
          <FieldGroup>
            {prefillOptions.length > 0 && (
              <Field>
                <FieldLabel htmlFor="nb-sim-prefill">{t("simPrefill")}</FieldLabel>
                <SmartCombobox
                  id="nb-sim-prefill"
                  options={prefillOptions}
                  value=""
                  placeholder={t("simPrefillPlaceholder")}
                  emptyText={t("commandEmpty")}
                  onValueChange={(sig) => {
                    const [inst, key, val] = JSON.parse(sig) as [string, string, string];
                    if (inst) {
                      setInstanceId(inst);
                      setChannelKey(key ?? "");
                      setChannelValue(val ?? "");
                    }
                  }}
                />
              </Field>
            )}

            <Field>
              <FieldLabel htmlFor="nb-sim-source">{t("simSource")}</FieldLabel>
              <SmartCombobox
                id="nb-sim-source"
                options={instanceOptions}
                value={instanceId}
                allowCustom
                customLabelPrefix={t("useCustomInstance")}
                placeholder={t("pickInstance")}
                emptyText={t("commandEmpty")}
                onValueChange={(nextId) => {
                  setInstanceId(nextId);
                  if (nextId) prefillForInstance(nextId);
                }}
              />
            </Field>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="nb-sim-ckey">{t("simChannelKey")}</FieldLabel>
                <Input
                  id="nb-sim-ckey"
                  className="font-mono text-xs"
                  value={channelKey}
                  onChange={(e) => setChannelKey(e.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="nb-sim-cval">{t("simChannelVal")}</FieldLabel>
                <Input
                  id="nb-sim-cval"
                  className="font-mono text-xs"
                  value={channelValue}
                  onChange={(e) => setChannelValue(e.target.value)}
                />
              </Field>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="nb-sim-user">{t("simUser")}</FieldLabel>
                <Input
                  id="nb-sim-user"
                  value={user}
                  onChange={(e) => setUser(e.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="nb-sim-uid">{t("simUserId")}</FieldLabel>
                <Input
                  id="nb-sim-uid"
                  className="font-mono text-xs"
                  value={userId}
                  onChange={(e) => setUserId(e.target.value)}
                />
              </Field>
            </div>

            <Field>
              <FieldLabel htmlFor="nb-sim-text">{t("simText")}</FieldLabel>
              <Textarea
                id="nb-sim-text"
                rows={3}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </Field>
          </FieldGroup>

          <Button
            type="button"
            disabled={busy || !instanceId.trim()}
            onClick={() => void runSimulation()}
          >
            {busy ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <PlayIcon data-icon="inline-start" />
            )}
            {busy ? t("simRunning") : t("simRun")}
          </Button>

          {error && (
            <Alert variant="destructive">
              <AlertCircleIcon />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          {result && (
            <>
              <Separator />
              <div className="flex flex-col gap-3">
                <p className="text-xs text-muted-foreground">
                  {lang === "zh"
                    ? `共检查 ${result.total_rules} 条规则，命中 ${result.matched_rules} 条`
                    : `Checked ${result.total_rules} rules, matched ${result.matched_rules}`}
                </p>

                {result.results.map((r) => (
                  <Card key={r.rule_id} size="sm">
                    <CardHeader className="pb-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          {r.matched ? (
                            <Badge variant="secondary" className="gap-1">
                              <CheckCircle2Icon
                                data-icon="inline-start"
                                className="text-status-healthy"
                              />
                              {t("simMatched")}
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="gap-1 text-muted-foreground">
                              <XCircleIcon data-icon="inline-start" />
                              {t("simSkipped")}
                            </Badge>
                          )}
                          <CardTitle className="font-mono text-xs">
                            {r.rule_id}
                          </CardTitle>
                          <Badge variant="outline" className="text-[10px]">
                            {r.type === "connect" ? t("typeConnect") : t("typeForward")}
                          </Badge>
                        </div>
                        <CardDescription className="text-xs">
                          {t(`reason_${r.reason}`)}
                        </CardDescription>
                      </div>
                    </CardHeader>

                    {r.matched && r.deliveries.length > 0 && (
                      <CardContent className="flex flex-col gap-2">
                        <span className="text-xs text-muted-foreground">
                          {t("simDeliveries")}
                        </span>
                        {r.deliveries.map((d, idx) => (
                          <Item key={idx} variant="muted" size="sm">
                            <ItemContent className="min-w-0 gap-1.5 text-xs">
                              <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
                                <span className="flex min-w-0 items-center gap-1.5 font-medium">
                                  <span>→</span>
                                  <PlatformIcon
                                    platform={d.target_platform}
                                    className="size-3.5"
                                  />
                                  <span>
                                    {d.target_instance} ({d.target_platform})
                                  </span>
                                </span>
                                <span className="min-w-0 break-all font-mono text-[11px] text-muted-foreground">
                                  {JSON.stringify(d.target_channel)}
                                </span>
                              </div>
                              {d.blocked_sensitive ? (
                                <Alert variant="destructive" className="py-2">
                                  <AlertCircleIcon />
                                  <AlertTitle className="text-xs">
                                    {t("simSensitiveWarn")}
                                  </AlertTitle>
                                </Alert>
                              ) : (
                                <div className="flex flex-col gap-1">
                                  {d.rich_header && (
                                    <div className="border-l-2 border-primary pl-2">
                                      <div className="font-medium">
                                        {d.rich_header.title}
                                      </div>
                                      {d.rich_header.content && (
                                        <div className="text-muted-foreground">
                                          {d.rich_header.content}
                                        </div>
                                      )}
                                    </div>
                                  )}
                                  <p className="whitespace-pre-wrap text-sm">
                                    {d.formatted_text}
                                  </p>
                                </div>
                              )}
                            </ItemContent>
                          </Item>
                        ))}
                      </CardContent>
                    )}
                  </Card>
                ))}
              </div>
            </>
          )}
        </div>

        <SheetFooter className="shrink-0 border-t pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t("close")}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
