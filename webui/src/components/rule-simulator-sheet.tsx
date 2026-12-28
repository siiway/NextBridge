import * as React from "react";
import { AlertCircleIcon, ArrowLeftIcon, PlayIcon } from "lucide-react";
import { PlatformIcon } from "@/components/platform-icon";
import { SmartCombobox, type SmartComboOption } from "@/components/smart-combobox";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/context/i18n-context";
import { api } from "@/lib/api";
import type { DriverStatus, PlatformInfo, RuleObject, SimulationResult } from "@/lib/types";
import { SimulationResults } from "@/pages/rules/simulation-results";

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

  const [stage, setStage] = React.useState("input");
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

  // A result describes one exact input, not the next variation of the draft.
  React.useEffect(() => {
    setResult(null);
    setStage("input");
    setError("");
  }, [instanceId, channelKey, channelValue, user, userId, text]);

  const selected = JSON.stringify([instanceId, channelKey, channelValue]);

  async function runSimulation() {
    setError("");
    setResult(null);
    setStage("input");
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
      setStage("result");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("actionFailed"));
    } finally {
      setBusy(false);
    }
  }

  const inputLabel = lang === "zh" ? "试跑输入" : "Test input";
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent size="lg" className="gap-0">
        <SheetHeader className="shrink-0 gap-1 border-b pr-12">
          <SheetTitle>{t("simTitle")}</SheetTitle>
          <SheetDescription>{t("simDesc")}</SheetDescription>
        </SheetHeader>
        <Tabs value={stage} onValueChange={setStage} className="min-h-0 flex-1 gap-0">
          <TabsList variant="line" className="mx-4 my-2 shrink-0">
            <TabsTrigger value="input">{inputLabel}</TabsTrigger>
            <TabsTrigger value="result" disabled={!result}>
              {t("colResult")}
            </TabsTrigger>
          </TabsList>
          <ScrollArea
            key={stage}
            className="min-h-0 flex-1 [&_[data-slot=scroll-area-viewport]>div]:!block"
          >
            <TabsContent value="input" className="p-4">
              <FieldGroup>
                <FieldSet disabled={busy} className="min-w-0">
                  {prefillOptions.length > 0 && (
                    <Field>
                      <FieldLabel htmlFor="nb-sim-prefill">{t("simPrefill")}</FieldLabel>
                      <SmartCombobox
                        id="nb-sim-prefill"
                        options={prefillOptions}
                        value={
                          prefillOptions.some((option) => option.value === selected) ? selected : ""
                        }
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
                </FieldSet>
                <Separator />
                <FieldSet disabled={busy} className="min-w-0">
                  <FieldLegend>{lang === "zh" ? "模拟消息" : "Simulated message"}</FieldLegend>
                  <Field>
                    <FieldLabel htmlFor="nb-sim-text">{t("simText")}</FieldLabel>
                    <Textarea
                      id="nb-sim-text"
                      rows={3}
                      value={text}
                      onChange={(e) => setText(e.target.value)}
                    />
                  </Field>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field>
                      <FieldLabel htmlFor="nb-sim-user">{t("simUser")}</FieldLabel>
                      <Input id="nb-sim-user" value={user} onChange={(e) => setUser(e.target.value)} />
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
                </FieldSet>
              </FieldGroup>
            </TabsContent>
            <TabsContent value="result" className="p-4 [overflow-wrap:anywhere]">
              {result && <SimulationResults result={result} />}
            </TabsContent>
          </ScrollArea>
        </Tabs>
        {error && (
          <div className="max-h-[25dvh] shrink-0 overflow-auto p-4">
            <Alert variant="destructive">
              <AlertCircleIcon />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          </div>
        )}
        <SheetFooter className="shrink-0 flex-row justify-end border-t pb-[max(1rem,env(safe-area-inset-bottom))]">
          {stage === "result" ? (
            <Button variant="outline" onClick={() => setStage("input")}>
              <ArrowLeftIcon data-icon="inline-start" />
              {inputLabel}
            </Button>
          ) : (
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              {t("close")}
            </Button>
          )}
          <Button disabled={busy || !instanceId.trim()} onClick={() => void runSimulation()}>
            {busy ? <Spinner data-icon="inline-start" /> : <PlayIcon data-icon="inline-start" />}
            {t(busy ? "simRunning" : "simRun")}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
