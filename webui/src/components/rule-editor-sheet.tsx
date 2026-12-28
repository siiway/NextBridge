import * as React from "react";
import {
  AlertCircleIcon,
  ArrowLeftRightIcon,
  ArrowRightIcon,
  ChevronDownIcon,
  CodeIcon,
  FormInputIcon,
  PlusIcon,
  ShieldCheckIcon,
  SparklesIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { toast } from "sonner";
import { CodeEditor } from "@/components/code-editor";
import {
  ConfigHelpPopover,
  DocsLinkButton,
  PlatformTag,
} from "@/components/config-help";
import { PlatformIcon } from "@/components/platform-icon";
import { SmartCombobox, type SmartComboOption } from "@/components/smart-combobox";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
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
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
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
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useI18n } from "@/context/i18n-context";
import { api, ApiError } from "@/lib/api";
import {
  parseConfig,
  stringifyConfig,
  type ConfigFormat,
} from "@/lib/config-format";
import { getPlatformDoc, RULE_TEMPLATE_VARS } from "@/lib/docs-catalog";
import type {
  DriverStatus,
  PlatformInfo,
  RuleMsgConfig,
  RuleObject,
} from "@/lib/types";
import { cn } from "@/lib/utils";

interface ChannelRow {
  uid: string;
  instanceId: string;
  fields: Array<{ key: string; value: string }>;
  msgOverride: RuleMsgConfig;
}

let rowSeq = 1;
const nextUid = () => `ch-${rowSeq++}`;

function healthDotClass(health?: string) {
  if (health === "healthy") return "bg-status-healthy";
  if (health === "starting" || health === "degraded") return "bg-status-warning";
  if (health === "unhealthy" || health === "error") return "bg-destructive";
  return "bg-muted-foreground";
}

function renderPreview(msgFormat: string, sampleMsg: string) {
  const ctx: Record<string, string> = {
    platform: "qq",
    instance_id: "qq_main",
    from: "qq_main",
    user: "Alice",
    nickname: "Alice",
    user_id: "123456",
    username: "@alice",
    msg: sampleMsg,
    time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    user_avatar: "",
    source_mentioned_self: "false",
  };
  let text = msgFormat || "{msg}";
  for (const [k, v] of Object.entries(ctx)) {
    text = text.replaceAll(`{${k}}`, v);
  }
  const rhMatch = text.match(/<richheader\b([^>]*)\/>/i);
  if (!rhMatch) return { body: text };
  const attrs = rhMatch[1];
  const title = attrs.match(/title="([^"]*)"/)?.[1];
  const content = attrs.match(/content="([^"]*)"/)?.[1];
  return {
    richTitle: title,
    richContent: content,
    body: text.replace(rhMatch[0], "").trim(),
  };
}

function ChannelRowCard({
  row,
  ruleType,
  drivers,
  platforms,
  instanceOptions,
  onChange,
  onRemove,
}: {
  row: ChannelRow;
  ruleType: "connect" | "forward";
  drivers: Record<string, DriverStatus>;
  platforms: PlatformInfo[];
  instanceOptions: SmartComboOption[];
  onChange: (next: ChannelRow) => void;
  onRemove: () => void;
}) {
  const { lang, t } = useI18n();
  const [overrideOpen, setOverrideOpen] = React.useState(() =>
    Object.values(row.msgOverride).some((v) => String(v ?? "").trim() !== ""),
  );

  const platformName = drivers[row.instanceId]?.platform ?? "";
  const platformInfo = platforms.find((p) => p.platform === platformName);
  const platformDoc = getPlatformDoc(platformName);

  const keyOptions = React.useMemo<SmartComboOption[]>(() => {
    const seen = new Set<string>();
    const list: SmartComboOption[] = [];
    for (const f of platformInfo?.channel_fields ?? []) {
      seen.add(f.key);
      list.push({
        value: f.key,
        label: f.key,
        description: lang === "zh" ? f.label_zh : f.label_en,
        badge: f.required ? (lang === "zh" ? "必填" : "req") : undefined,
      });
    }
    if (platformName === "discord" && !seen.has("webhook_url")) {
      list.push({
        value: "webhook_url",
        label: "webhook_url",
        description: lang === "zh" ? "频道 Webhook URL" : "Channel Webhook URL",
      });
    }
    return list;
  }, [platformInfo, platformName, lang]);

  function defaultFieldsFor(instId: string) {
    const pName = drivers[instId]?.platform;
    const pInfo = platforms.find((p) => p.platform === pName);
    if (pInfo?.channel_fields.length) {
      return pInfo.channel_fields
        .filter((f, idx) => f.required || idx === 0)
        .map((f) => ({ key: f.key, value: "" }));
    }
    return [{ key: "chat_id", value: "" }];
  }

  return (
    <Card size="sm">
      <CardContent className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <PlatformTag platform={platformName} />
          <div className="min-w-0 flex-1">
            <SmartCombobox
              options={instanceOptions}
              value={row.instanceId}
              allowCustom
              customLabelPrefix={t("useCustomInstance")}
              placeholder={t("pickInstance")}
              ariaLabel={t("instanceLabel")}
              emptyText={t("commandEmpty")}
              onValueChange={(nextId) => {
                onChange({
                  ...row,
                  instanceId: nextId,
                  fields:
                    nextId && nextId !== row.instanceId
                      ? defaultFieldsFor(nextId)
                      : row.fields,
                });
              }}
            />
          </div>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={onRemove}
                aria-label={t("delete")}
              >
                <Trash2Icon />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("delete")}</TooltipContent>
          </Tooltip>
        </div>

        <div className="flex flex-col gap-2">
          {row.fields.map((field, fIdx) => {
            const hint = platformInfo?.channel_fields.find((h) => h.key === field.key);
            const fieldDoc = platformDoc?.channelFieldDocs[field.key];
            return (
              <div key={fIdx} className="flex flex-col gap-1">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <div className="sm:w-44 sm:shrink-0">
                    <SmartCombobox
                      options={keyOptions}
                      value={field.key}
                      allowCustom
                      customLabelPrefix={t("useCustomKey")}
                      placeholder={t("pickFieldKey")}
                      emptyText={t("commandEmpty")}
                      onValueChange={(nextKey) => {
                        const nextFields = row.fields.slice();
                        nextFields[fIdx] = { ...field, key: nextKey };
                        onChange({ ...row, fields: nextFields });
                      }}
                    />
                  </div>
                  <div className="flex min-w-0 flex-1 items-center gap-1.5">
                    <Input
                      className="font-mono text-xs"
                      aria-label={field.key || t("simChannelVal")}
                      value={field.value}
                      placeholder={hint?.placeholder || field.key || "value"}
                      onChange={(e) => {
                        const nextFields = row.fields.slice();
                        nextFields[fIdx] = { ...field, value: e.target.value };
                        onChange({ ...row, fields: nextFields });
                      }}
                    />
                    {row.fields.length > 1 && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            onClick={() =>
                              onChange({
                                ...row,
                                fields: row.fields.filter((_, i) => i !== fIdx),
                              })
                            }
                            aria-label={t("delete")}
                          >
                            <XIcon />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>{t("delete")}</TooltipContent>
                      </Tooltip>
                    )}
                  </div>
                </div>
                {fieldDoc && (
                  <p className="pl-1 text-xs text-muted-foreground">
                    {fieldDoc[lang]}
                  </p>
                )}
              </div>
            );
          })}

          <div className="flex flex-wrap items-center justify-between gap-1 pt-0.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() =>
                onChange({
                  ...row,
                  fields: [...row.fields, { key: "", value: "" }],
                })
              }
            >
              <PlusIcon data-icon="inline-start" />
              {t("addField")}
            </Button>
            {platformDoc && (
              <DocsLinkButton
                slug={platformDoc.docSlug}
                variant="link"
                size="sm"
                label={platformDoc.short + " " + t("openDocs")}
              />
            )}
          </div>
        </div>

        {ruleType === "connect" && (
          <Collapsible open={overrideOpen} onOpenChange={setOverrideOpen}>
            <CollapsibleTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-auto w-full justify-between whitespace-normal"
              >
                <span>{t("perChannelOverride")}</span>
                <ChevronDownIcon
                  data-icon="inline-end"
                  className={cn(
                    "transition-transform",
                    overrideOpen && "rotate-180",
                  )}
                />
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="mt-2 flex flex-col gap-3 rounded-md border bg-muted/30 p-3">
                <p className="text-xs text-muted-foreground">
                  {t("perChannelOverrideDesc")}
                </p>
                <FieldGroup className="gap-3">
                  <Field>
                    <FieldLabel htmlFor={`msg_format-${row.uid}`} className="font-mono text-xs">msg_format</FieldLabel>
                    <Input
                      id={`msg_format-${row.uid}`}
                      className="font-mono text-xs"
                      placeholder="{user}: {msg}"
                      value={String(row.msgOverride.msg_format ?? "")}
                      onChange={(e) =>
                        onChange({
                          ...row,
                          msgOverride: {
                            ...row.msgOverride,
                            msg_format: e.target.value,
                          },
                        })
                      }
                    />
                  </Field>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field>
                      <FieldLabel htmlFor={`webhook_title-${row.uid}`} className="font-mono text-xs">webhook_title</FieldLabel>
                      <Input
                        id={`webhook_title-${row.uid}`}
                        className="font-mono text-xs"
                        placeholder="{user} @ {from}"
                        value={String(row.msgOverride.webhook_title ?? "")}
                        onChange={(e) =>
                          onChange({
                            ...row,
                            msgOverride: {
                              ...row.msgOverride,
                              webhook_title: e.target.value,
                            },
                          })
                        }
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor={`webhook_avatar-${row.uid}`} className="font-mono text-xs">webhook_avatar</FieldLabel>
                      <Input
                        id={`webhook_avatar-${row.uid}`}
                        className="font-mono text-xs"
                        placeholder="{user_avatar}"
                        value={String(row.msgOverride.webhook_avatar ?? "")}
                        onChange={(e) =>
                          onChange({
                            ...row,
                            msgOverride: {
                              ...row.msgOverride,
                              webhook_avatar: e.target.value,
                            },
                          })
                        }
                      />
                    </Field>
                  </div>
                </FieldGroup>
              </div>
            </CollapsibleContent>
          </Collapsible>
        )}
      </CardContent>
    </Card>
  );
}

export function RuleEditorSheet({
  open,
  isNew,
  rule,
  rulesSha,
  rulesFormat = "json",
  drivers,
  platforms,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  isNew: boolean;
  rule: RuleObject | null;
  rulesSha: string | null;
  rulesFormat?: ConfigFormat;
  drivers: Record<string, DriverStatus>;
  platforms: PlatformInfo[];
  onOpenChange: (open: boolean) => void;
  onSaved: () => Promise<void>;
}) {
  const { lang, t } = useI18n();
  const [mode, setMode] = React.useState<"visual" | "json">("visual");
  const [ruleId, setRuleId] = React.useState("");
  const [ruleType, setRuleType] = React.useState<"connect" | "forward">("connect");
  const [channels, setChannels] = React.useState<ChannelRow[]>([]);
  const [fromRows, setFromRows] = React.useState<ChannelRow[]>([]);
  const [toRows, setToRows] = React.useState<ChannelRow[]>([]);
  const [keywordsText, setKeywordsText] = React.useState("");
  const [includeText, setIncludeText] = React.useState("");
  const [excludeText, setExcludeText] = React.useState("");
  const [msgFormat, setMsgFormat] = React.useState("{user} ({platform}): {msg}");
  const [webhookTitle, setWebhookTitle] = React.useState("");
  const [webhookAvatar, setWebhookAvatar] = React.useState("");
  const [webhookMsgFormat, setWebhookMsgFormat] = React.useState("");
  const [botMsgFormat, setBotMsgFormat] = React.useState("");
  const [rawCode, setRawCode] = React.useState(() => stringifyConfig({}, rulesFormat));
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [conflict, setConflict] = React.useState(false);

  const instanceOptions = React.useMemo<SmartComboOption[]>(
    () =>
      Object.entries(drivers).map(([id, st]) => ({
        value: id,
        label: id,
        description: st.platform,
        badge: st.health,
        icon: <PlatformIcon platform={st.platform} className="size-4" />,
        dotColorClass: healthDotClass(st.health),
      })),
    [drivers],
  );

  const defaultFieldsFor = React.useCallback(
    (instId: string) => {
      const pName = drivers[instId]?.platform;
      const pInfo = platforms.find((p) => p.platform === pName);
      if (pInfo?.channel_fields.length) {
        return pInfo.channel_fields
          .filter((f, idx) => f.required || idx === 0)
          .map((f) => ({ key: f.key, value: "" }));
      }
      return [{ key: "chat_id", value: "" }];
    },
    [drivers, platforms],
  );

  const mapToRows = React.useCallback(
    (obj?: Record<string, Record<string, unknown>>): ChannelRow[] => {
      if (!obj) return [];
      return Object.entries(obj).map(([instId, data]) => {
        const fields: Array<{ key: string; value: string }> = [];
        let msgOverride: RuleMsgConfig = {};
        for (const [k, v] of Object.entries(data || {})) {
          if (k === "msg" && v && typeof v === "object") {
            msgOverride = { ...(v as RuleMsgConfig) };
            continue;
          }
          fields.push({ key: k, value: String(v ?? "") });
        }
        return {
          uid: nextUid(),
          instanceId: instId,
          fields: fields.length ? fields : defaultFieldsFor(instId),
          msgOverride,
        };
      });
    },
    [defaultFieldsFor],
  );

  const rowsToMap = (rows: ChannelRow[]) => {
    const out: Record<string, Record<string, unknown>> = {};
    for (const row of rows) {
      const id = row.instanceId.trim();
      if (!id) continue;
      const entry: Record<string, unknown> = {};
      for (const f of row.fields) {
        if (f.key.trim() && f.value.trim() !== "") {
          entry[f.key.trim()] = f.value.trim();
        }
      }
      const cleanedMsg: RuleMsgConfig = {};
      for (const [mk, mv] of Object.entries(row.msgOverride)) {
        if (mv !== undefined && mv !== null && String(mv).trim() !== "") {
          cleanedMsg[mk] = typeof mv === "string" ? mv.trim() : mv;
        }
      }
      if (Object.keys(cleanedMsg).length > 0) {
        entry.msg = cleanedMsg;
      }
      out[id] = entry;
    }
    return out;
  };

  const buildRuleObject = React.useCallback((): RuleObject => {
    const out: RuleObject = {};
    if (ruleId.trim()) out.id = ruleId.trim();
    out.type = ruleType;
    if (ruleType === "connect") {
      out.channels = rowsToMap(channels);
    } else {
      out.from = rowsToMap(fromRows);
      out.to = rowsToMap(toRows);
    }
    const splitCsv = (s: string) =>
      s
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
    const keywords = splitCsv(keywordsText);
    const include = splitCsv(includeText);
    const exclude = splitCsv(excludeText);
    if (keywords.length || include.length || exclude.length) {
      out.match = {};
      if (keywords.length) out.match.keywords = keywords;
      if (include.length || exclude.length) {
        out.match.users = { include, exclude };
      }
    }
    const msg: RuleMsgConfig = {};
    if (msgFormat.trim()) msg.msg_format = msgFormat;
    if (webhookTitle.trim()) msg.webhook_title = webhookTitle.trim();
    if (webhookAvatar.trim()) msg.webhook_avatar = webhookAvatar.trim();
    if (webhookMsgFormat.trim()) msg.webhook_msg_format = webhookMsgFormat;
    if (botMsgFormat.trim()) msg.bot_msg_format = botMsgFormat;
    if (Object.keys(msg).length) out.msg = msg;
    return out;
  }, [
    ruleId,
    ruleType,
    channels,
    fromRows,
    toRows,
    keywordsText,
    includeText,
    excludeText,
    msgFormat,
    webhookTitle,
    webhookAvatar,
    webhookMsgFormat,
    botMsgFormat,
  ]);

  const hydrate = React.useCallback(
    (r: RuleObject | null) => {
      setError("");
      setConflict(false);
      setMode("visual");
      const instIds = Object.keys(drivers);
      if (!r) {
        setRuleId("");
        setRuleType("connect");
        const firstTwo = instIds.slice(0, 2);
        setChannels(
          firstTwo.length
            ? firstTwo.map((id) => ({
                uid: nextUid(),
                instanceId: id,
                fields: defaultFieldsFor(id),
                msgOverride: {},
              }))
            : [
                {
                  uid: nextUid(),
                  instanceId: "",
                  fields: [{ key: "group_id", value: "" }],
                  msgOverride: {},
                },
              ],
        );
        setFromRows(
          firstTwo[0]
            ? [
                {
                  uid: nextUid(),
                  instanceId: firstTwo[0],
                  fields: defaultFieldsFor(firstTwo[0]),
                  msgOverride: {},
                },
              ]
            : [
                {
                  uid: nextUid(),
                  instanceId: "",
                  fields: [{ key: "group_id", value: "" }],
                  msgOverride: {},
                },
              ],
        );
        setToRows(
          firstTwo[1]
            ? [
                {
                  uid: nextUid(),
                  instanceId: firstTwo[1],
                  fields: defaultFieldsFor(firstTwo[1]),
                  msgOverride: {},
                },
              ]
            : [],
        );
        setKeywordsText("");
        setIncludeText("");
        setExcludeText("");
        setMsgFormat("{user} ({platform}): {msg}");
        setWebhookTitle("");
        setWebhookAvatar("");
        setWebhookMsgFormat("");
        setBotMsgFormat("");
        setRawCode(stringifyConfig({}, rulesFormat));
        return;
      }

      setRuleId(String(r.id || ""));
      setRuleType(r.type === "connect" ? "connect" : "forward");
      setChannels(mapToRows(r.channels));
      setFromRows(mapToRows(r.from));
      setToRows(mapToRows(r.to));
      setKeywordsText((r.match?.keywords || []).join(", "));
      setIncludeText((r.match?.users?.include || []).join(", "));
      setExcludeText((r.match?.users?.exclude || []).join(", "));
      setMsgFormat(String(r.msg?.msg_format ?? "{user} ({platform}): {msg}"));
      setWebhookTitle(String(r.msg?.webhook_title ?? ""));
      setWebhookAvatar(String(r.msg?.webhook_avatar ?? ""));
      setWebhookMsgFormat(String(r.msg?.webhook_msg_format ?? ""));
      setBotMsgFormat(String(r.msg?.bot_msg_format ?? ""));
      setRawCode(stringifyConfig(r, rulesFormat));
    },
    [drivers, defaultFieldsFor, mapToRows, rulesFormat],
  );

  // A live health refresh replaces `drivers` and therefore `hydrate`. It must not reset an open draft.
  const editing = React.useRef<RuleObject | null | undefined>(undefined);
  React.useEffect(() => {
    if (!open) {
      editing.current = undefined;
    } else if (editing.current !== rule) {
      editing.current = rule;
      hydrate(rule);
    }
  }, [open, rule, hydrate]);

  function handleModeChange(next: string) {
    if (next !== "visual" && next !== "json") return;
    if (next === mode) return;
    if (next === "json") {
      setRawCode(stringifyConfig(buildRuleObject(), rulesFormat));
      setError("");
    } else {
      const parsed = parseConfig(rawCode, rulesFormat);
      if (!parsed.ok) {
        setError(`${t("syntaxInvalid")}: ${parsed.message}`);
        return;
      }
      hydrate(parsed.value as RuleObject);
    }
    setMode(next);
  }

  async function onSave(force = false) {
    setError("");
    setConflict(false);
    let payload: RuleObject;
    if (mode === "json") {
      const parsed = parseConfig(rawCode, rulesFormat);
      if (!parsed.ok) {
        setError(`${t("syntaxInvalid")}: ${parsed.message}`);
        return;
      }
      payload = parsed.value as RuleObject;
    } else {
      payload = buildRuleObject();
    }

    setBusy(true);
    try {
      if (isNew) {
        await api.createRule(payload, { expectedSha: rulesSha, force });
      } else {
        const targetId = String(rule?.id || payload.id || "");
        await api.updateRule(targetId, payload, { expectedSha: rulesSha, force });
      }
      toast.success(t("ruleSaved"));
      await onSaved();
      onOpenChange(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setConflict(true);
        setError(t("conflictMsg"));
      } else {
        setError(err instanceof Error ? err.message : t("actionFailed"));
      }
    } finally {
      setBusy(false);
    }
  }

  const preview = renderPreview(msgFormat, t("previewSampleMsg"));

  function renderChannelSection(
    title: string,
    rows: ChannelRow[],
    setRows: React.Dispatch<React.SetStateAction<ChannelRow[]>>,
  ) {
    const firstId = Object.keys(drivers).find(
      (id) => !rows.some((row) => row.instanceId === id),
    ) ?? "";
    return (
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-medium">{title}</h3>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              setRows((prev) => [
                ...prev,
                {
                  uid: nextUid(),
                  instanceId: firstId,
                  fields: firstId
                    ? defaultFieldsFor(firstId)
                    : [{ key: "chat_id", value: "" }],
                  msgOverride: {},
                },
              ])
            }
          >
            <PlusIcon data-icon="inline-start" />
            {t("addChannel")}
          </Button>
        </div>

        <div className="flex flex-col gap-2.5">
          {rows.map((row) => (
            <ChannelRowCard
              key={row.uid}
              row={row}
              ruleType={ruleType}
              drivers={drivers}
              platforms={platforms}
              instanceOptions={instanceOptions}
              onChange={(updated) =>
                setRows((prev) =>
                  prev.map((r) => (r.uid === row.uid ? updated : r)),
                )
              }
              onRemove={() =>
                setRows((prev) => prev.filter((r) => r.uid !== row.uid))
              }
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent size="lg" className="gap-0">
        <SheetHeader className="shrink-0 border-b pr-12 sm:pl-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <SheetTitle>
                {isNew ? t("ruleEditorNew") : t("ruleEditorEdit")}
              </SheetTitle>
              <SheetDescription>{t("ruleEditorDesc")}</SheetDescription>
            </div>
            <DocsLinkButton slug="rules" variant="outline" size="sm" />
          </div>
        </SheetHeader>

        <div className="nb-scroll-stable min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 [overflow-wrap:anywhere] sm:px-6">
          <Tabs value={mode} onValueChange={handleModeChange} className="gap-5">
            <TabsList>
              <TabsTrigger value="visual">
                <FormInputIcon data-icon="inline-start" />
                {t("modeVisual")}
              </TabsTrigger>
              <TabsTrigger value="json">
                <CodeIcon data-icon="inline-start" />
                {rulesFormat.toUpperCase()}
              </TabsTrigger>
            </TabsList>

            {error && (
              <Alert variant="destructive">
                <AlertCircleIcon />
                <AlertTitle>{conflict ? t("conflictMsg") : t("actionFailed")}</AlertTitle>
                <AlertDescription className="flex flex-col gap-2">
                  <span>{error}</span>
                  {conflict && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          void onSaved();
                          onOpenChange(false);
                        }}
                      >
                        {t("reloadLatest")}
                      </Button>
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        disabled={busy}
                        onClick={() => void onSave(true)}
                      >
                        {t("forceOverwrite")}
                      </Button>
                    </div>
                  )}
                </AlertDescription>
              </Alert>
            )}

            <TabsContent value="json">
              <CodeEditor
                value={rawCode}
                onChange={setRawCode}
                language={rulesFormat}
                minHeight="400px"
                maxHeight="600px"
                ariaLabel={`${rulesFormat.toUpperCase()} editor`}
              />
            </TabsContent>

            <TabsContent value="visual" className="flex flex-col gap-6">
              <FieldGroup>
                <Field data-disabled={!isNew}>
                  <div className="flex items-center gap-1">
                    <FieldLabel htmlFor="nb-rule-id">{t("ruleIdLabel")}</FieldLabel>
                    <ConfigHelpPopover
                      title="id"
                      description={t("ruleIdDetail")}
                      docSlug="rules#规则-id"
                    />
                  </div>
                  <Input
                    id="nb-rule-id"
                    className="font-mono text-sm"
                    placeholder="e.g. main_qq_discord"
                    value={ruleId}
                    disabled={!isNew}
                    onChange={(e) => setRuleId(e.target.value)}
                  />
                  <FieldDescription>{t("ruleIdHelper")}</FieldDescription>
                </Field>

                <FieldSet>
                  <FieldLegend variant="label" id="nb-rule-type">{t("ruleTypeLabel")}</FieldLegend>
                  <RadioGroup
                    aria-labelledby="nb-rule-type"
                    value={ruleType}
                    onValueChange={(next) => {
                      if (next === "connect" || next === "forward") {
                        setRuleType(next);
                      }
                    }}
                    className="grid grid-cols-1 gap-3 sm:grid-cols-2"
                  >
                    {(["connect", "forward"] as const).map((tp) => {
                      const radioId = `nb-rule-type-${tp}`;
                      return (
                        <FieldLabel key={tp} htmlFor={radioId}>
                          <Field orientation="horizontal">
                            <FieldContent>
                              <FieldTitle className="flex-wrap">
                                {tp === "connect" ? (
                                  <ArrowLeftRightIcon className="size-4 shrink-0" />
                                ) : (
                                  <ArrowRightIcon className="size-4 shrink-0" />
                                )}
                                <span>
                                  {tp === "connect" ? t("typeConnect") : t("typeForward")}
                                </span>
                                <Badge variant="outline" className="ml-1 font-mono text-[10px]">
                                  {tp}
                                </Badge>
                              </FieldTitle>
                              <FieldDescription className="text-xs">
                                {tp === "connect"
                                  ? t("connectExplain")
                                  : t("forwardExplain")}
                              </FieldDescription>
                            </FieldContent>
                            <RadioGroupItem id={radioId} value={tp} />
                          </Field>
                        </FieldLabel>
                      );
                    })}
                  </RadioGroup>
                </FieldSet>
              </FieldGroup>

              <Separator />

              {ruleType === "connect" ? (
                renderChannelSection(t("channelsSection"), channels, setChannels)
              ) : (
                <div className="flex flex-col gap-5">
                  {renderChannelSection(t("fromSection"), fromRows, setFromRows)}
                  {renderChannelSection(t("toSection"), toRows, setToRows)}
                </div>
              )}

              <Accordion type="single" collapsible className="rounded-lg border px-4">
                <AccordionItem value="match" className="border-none">
                  <AccordionTrigger>{t("conditionsTitle")}</AccordionTrigger>
                  <AccordionContent>
                    <div className="flex flex-col gap-4 pb-2">
                      <p className="text-xs text-muted-foreground">
                        {t("conditionsDesc")}
                      </p>
                      <FieldGroup className="gap-4">
                        <Field>
                          <FieldLabel htmlFor="nb-rule-kw">{t("keywordsLabel")}</FieldLabel>
                          <Input
                            id="nb-rule-kw"
                            placeholder="deploy, release"
                            value={keywordsText}
                            onChange={(e) => setKeywordsText(e.target.value)}
                          />
                          <FieldDescription>{t("keywordsHelper")}</FieldDescription>
                        </Field>
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                          <Field>
                            <FieldLabel htmlFor="nb-rule-inc">{t("usersInclude")}</FieldLabel>
                            <Input
                              id="nb-rule-inc"
                              className="font-mono text-xs"
                              placeholder="123456, global_uid"
                              value={includeText}
                              onChange={(e) => setIncludeText(e.target.value)}
                            />
                            <FieldDescription>{t("includeHelper")}</FieldDescription>
                          </Field>
                          <Field>
                            <FieldLabel htmlFor="nb-rule-exc">{t("usersExclude")}</FieldLabel>
                            <Input
                              id="nb-rule-exc"
                              className="font-mono text-xs"
                              placeholder="bot_id"
                              value={excludeText}
                              onChange={(e) => setExcludeText(e.target.value)}
                            />
                            <FieldDescription>{t("excludeHelper")}</FieldDescription>
                          </Field>
                        </div>
                      </FieldGroup>
                    </div>
                  </AccordionContent>
                </AccordionItem>
              </Accordion>

              <div className="flex flex-col gap-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-medium">{t("formatTitle")}</h3>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button type="button" variant="outline" size="sm">
                        <SparklesIcon data-icon="inline-start" />
                        {t("insertVar")}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="end" className="w-80 max-w-[calc(100vw-2rem)] max-h-(--radix-popover-content-available-height) overflow-y-auto p-2">
                      <PopoverHeader className="px-2 py-1.5">
                        <PopoverTitle className="text-xs">
                          {t("insertVarTitle")}
                        </PopoverTitle>
                        <PopoverDescription className="text-xs">
                          {lang === "zh" ? "点击即可插入到消息模板" : "Click to append to template"}
                        </PopoverDescription>
                      </PopoverHeader>
                      <div className="mt-1 flex max-h-72 flex-col gap-0.5 overflow-y-auto">
                        {RULE_TEMPLATE_VARS.map((v) => (
                          <Button
                            key={v.label}
                            type="button"
                            variant="ghost"
                            onClick={() =>
                              setMsgFormat((prev) =>
                                v.isPreset
                                  ? v.token
                                  : `${prev}${prev ? " " : ""}${v.token}`,
                              )
                            }
                            className="h-auto w-full flex-col items-start gap-0.5 px-2.5 py-2 text-left whitespace-normal"
                          >
                            <span className="font-mono text-xs font-medium">
                              {v.label}
                            </span>
                            <span className="text-xs font-normal text-muted-foreground">
                              {v.desc[lang]}
                            </span>
                          </Button>
                        ))}
                      </div>
                    </PopoverContent>
                  </Popover>
                </div>

                <Field>
                  <FieldLabel htmlFor="nb-rule-fmt">{t("msgFormatLabel")}</FieldLabel>
                  <Textarea
                    id="nb-rule-fmt"
                    rows={3}
                    className="font-mono text-xs"
                    value={msgFormat}
                    onChange={(e) => setMsgFormat(e.target.value)}
                  />
                </Field>

                <Accordion type="single" collapsible className="rounded-lg border px-4">
                  <AccordionItem value="webhook" className="border-none">
                    <AccordionTrigger>{t("webhookSectionTitle")}</AccordionTrigger>
                    <AccordionContent>
                      <FieldGroup className="gap-3 pb-2">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <Field>
                            <FieldLabel htmlFor="nb-wh-title" className="text-xs">
                              {t("webhookTitleLabel")}
                            </FieldLabel>
                            <Input
                              id="nb-wh-title"
                              className="font-mono text-xs"
                              placeholder="{user} @ {from}"
                              value={webhookTitle}
                              onChange={(e) => setWebhookTitle(e.target.value)}
                            />
                          </Field>
                          <Field>
                            <FieldLabel htmlFor="nb-wh-avatar" className="text-xs">
                              {t("webhookAvatarLabel")}
                            </FieldLabel>
                            <Input
                              id="nb-wh-avatar"
                              className="font-mono text-xs"
                              placeholder="{user_avatar}"
                              value={webhookAvatar}
                              onChange={(e) => setWebhookAvatar(e.target.value)}
                            />
                          </Field>
                        </div>
                        <Field>
                          <FieldLabel htmlFor="nb-wh-fmt" className="text-xs">
                            {t("webhookMsgFormatLabel")}
                          </FieldLabel>
                          <Input
                            id="nb-wh-fmt"
                            className="font-mono text-xs"
                            placeholder="{msg}"
                            value={webhookMsgFormat}
                            onChange={(e) => setWebhookMsgFormat(e.target.value)}
                          />
                        </Field>
                        <Field>
                          <FieldLabel htmlFor="nb-bot-fmt" className="text-xs">
                            {t("botMsgFormatLabel")}
                          </FieldLabel>
                          <Input
                            id="nb-bot-fmt"
                            className="font-mono text-xs"
                            placeholder="{user}: {msg}"
                            value={botMsgFormat}
                            onChange={(e) => setBotMsgFormat(e.target.value)}
                          />
                        </Field>
                      </FieldGroup>
                    </AccordionContent>
                  </AccordionItem>
                </Accordion>

                <Card size="sm" className="bg-muted/30">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-xs text-muted-foreground">
                      {t("previewLabel")}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-2">
                    <div className="rounded-lg border bg-card p-3 shadow-xs">
                      {preview.richTitle && (
                        <div className="mb-2 flex flex-col border-l-2 border-primary pl-2.5">
                          <span className="text-xs font-semibold">
                            {preview.richTitle}
                          </span>
                          {preview.richContent && (
                            <span className="text-xs text-muted-foreground">
                              {preview.richContent}
                            </span>
                          )}
                        </div>
                      )}
                      <p className="whitespace-pre-wrap text-sm">{preview.body}</p>
                    </div>
                    <CardDescription className="flex items-start gap-1.5 text-xs">
                      <ShieldCheckIcon className="mt-0.5 size-3.5 shrink-0" />
                      <span>{t("sensitiveNote")}</span>
                    </CardDescription>
                  </CardContent>
                </Card>
              </div>
            </TabsContent>
          </Tabs>
        </div>

        <SheetFooter className="flex-row justify-end gap-2 shrink-0 border-t pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t("cancel")}
          </Button>
          <Button type="button" disabled={busy} onClick={() => void onSave(false)}>
            {busy && <Spinner data-icon="inline-start" />}
            {busy ? t("saving") : t("saveRule")}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
