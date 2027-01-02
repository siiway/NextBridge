import * as React from "react";
import { ChevronDownIcon, ShieldCheckIcon, SparklesIcon, XIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useI18n } from "@/context/i18n-context";
import { RULE_TEMPLATE_VARS } from "@/lib/docs-catalog";
import { cn } from "@/lib/utils";
import { joinValues, splitValues, type RuleDraft, type UpdateDraft } from "./draft";
import { MessagePreview } from "./message-preview";

type FormProps = { draft: RuleDraft; update: UpdateDraft };

export function MatchFields({ draft, update }: FormProps) {
  const { t } = useI18n();
  const fields = [
    ["keywords", t("keywordsLabel"), "deploy, release", t("keywordsHelper")],
    ["include", t("usersInclude"), "123456, global_uid", t("includeHelper")],
    ["exclude", t("usersExclude"), "bot_id", t("excludeHelper")],
  ] as const;
  return (
    <FieldSet>
      <FieldLegend>{t("conditionsTitle")}</FieldLegend>
      <FieldDescription>{t("conditionsDesc")}</FieldDescription>
      <FieldGroup>
        {fields.map(([key, label, placeholder, hint]) => {
          const values = splitValues(draft[key]);
          return (
            <Field key={key}>
              <FieldLabel htmlFor={`rule-${key}`}>{label}</FieldLabel>
              <Input
                id={`rule-${key}`}
                value={draft[key]}
                placeholder={placeholder}
                onChange={(event) => update({ [key]: event.target.value })}
              />
              <FieldDescription>{hint}</FieldDescription>
              {values.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {values.map((value, index) => (
                    <Badge key={`${value}-${index}`} variant="secondary" className="max-w-full">
                      <span className="truncate">{value}</span>
                      <button
                        type="button"
                        aria-label={`${t("delete")}: ${value}`}
                        className="rounded-sm focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={() =>
                          update({ [key]: joinValues(values.filter((_, i) => index !== i)) })
                        }
                      >
                        <XIcon className="size-3" />
                      </button>
                    </Badge>
                  ))}
                </div>
              )}
            </Field>
          );
        })}
      </FieldGroup>
    </FieldSet>
  );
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
    text = text.replaceAll(`{${k}}`, () => v);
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

export function MessageFields({ draft: { msg }, update }: FormProps) {
  const { lang, t } = useI18n();
  const [pickerOpen, setPickerOpen] = React.useState(false);
  const format = String(msg.msg_format ?? "");
  const preview = renderPreview(format, t("previewSampleMsg"));
  const overrides = [
    ["webhook_title", t("webhookTitleLabel"), "{user} @ {from}"],
    ["webhook_avatar", t("webhookAvatarLabel"), "{user_avatar}"],
    ["webhook_msg_format", t("webhookMsgFormatLabel"), "{msg}"],
    ["bot_msg_format", t("botMsgFormatLabel"), "{user}: {msg}"],
  ] as const;
  const change = (key: string, value: string) => update({ msg: { ...msg, [key]: value } });
  return (
    <FieldSet>
      <FieldLegend>{t("formatTitle")}</FieldLegend>
      <FieldGroup>
        <Field>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <FieldLabel htmlFor="nb-rule-fmt" className="flex-wrap gap-1.5">
              {t("msgFormatLabel")}
              <span className="font-mono text-xs font-normal text-muted-foreground">msg_format</span>
            </FieldLabel>
            <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm" type="button">
                  <SparklesIcon data-icon="inline-start" />
                  {t("insertVar")}
                </Button>
              </PopoverTrigger>
              <PopoverContent
                align="end"
                className="max-h-(--radix-popover-content-available-height) w-80 max-w-[calc(100vw-2rem)] overflow-y-auto"
              >
                <PopoverHeader>
                  <PopoverTitle>{t("insertVarTitle")}</PopoverTitle>
                  <PopoverDescription>
                    {lang === "zh" ? "点击即可插入到消息模板" : "Click to append to template"}
                  </PopoverDescription>
                </PopoverHeader>
                <div className="flex flex-col gap-1">
                  {RULE_TEMPLATE_VARS.map(({ label, token, isPreset, desc }) => (
                    <Button
                      key={label}
                      type="button"
                      variant="ghost"
                      className="h-auto flex-col items-start gap-1 text-left whitespace-normal"
                      onClick={() => {
                        change("msg_format", isPreset ? token : `${format}${format ? " " : ""}${token}`);
                        setPickerOpen(false);
                      }}
                    >
                      <span className="font-mono text-xs">{label}</span>
                      <span className="text-xs font-normal text-muted-foreground">{desc[lang]}</span>
                    </Button>
                  ))}
                </div>
              </PopoverContent>
            </Popover>
          </div>
          <Textarea
            id="nb-rule-fmt"
            className="min-h-28 font-mono"
            value={format}
            onChange={(event) => change("msg_format", event.target.value)}
          />
        </Field>
        <MessagePreview
          header={t("previewLabel")}
          title={preview.richTitle}
          content={preview.richContent}
          text={preview.body}
        />
        <FieldDescription className="flex items-start gap-2">
          <ShieldCheckIcon className="mt-0.5 size-4 shrink-0" />
          {t("sensitiveNote")}
        </FieldDescription>
        <Separator />
        <Collapsible defaultOpen={overrides.some(([key]) => Boolean(msg[key]))}>
          <CollapsibleTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              className="app-disclosure-trigger group h-auto w-full justify-between text-left whitespace-normal"
            >
              {t("webhookSectionTitle")}
              <ChevronDownIcon
                data-icon="inline-end"
                className="transition-transform group-data-[state=open]:rotate-180"
              />
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <FieldGroup className="grid gap-4 pt-4 sm:grid-cols-2">
              {overrides.map(([key, label, placeholder]) => (
                <Field key={key} className={cn(key.endsWith("msg_format") ? "sm:col-span-2" : undefined)}>
                  <FieldLabel htmlFor={`rule-${key}`} className="flex-wrap gap-1.5">
                    {label}
                    <span className="font-mono text-xs font-normal text-muted-foreground">{key}</span>
                  </FieldLabel>
                  {key.endsWith("msg_format") ? (
                    <Textarea
                      id={`rule-${key}`}
                      className="min-h-20 font-mono"
                      placeholder={placeholder}
                      value={msg[key] ?? ""}
                      onChange={(event) => change(key, event.target.value)}
                    />
                  ) : (
                    <Input
                      id={`rule-${key}`}
                      placeholder={placeholder}
                      value={msg[key] ?? ""}
                      onChange={(event) => change(key, event.target.value)}
                    />
                  )}
                </Field>
              ))}
            </FieldGroup>
          </CollapsibleContent>
        </Collapsible>
      </FieldGroup>
    </FieldSet>
  );
}
