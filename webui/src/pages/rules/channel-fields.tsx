import * as React from "react";
import {
  ArrowLeftRightIcon,
  ArrowRightIcon,
  ChevronDownIcon,
  PlusIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { ConfigHelpPopover, DocsLinkButton } from "@/components/config-help";
import { PlatformIcon } from "@/components/platform-icon";
import { SmartCombobox, type SmartComboOption } from "@/components/smart-combobox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useI18n } from "@/context/i18n-context";
import { getPlatformDoc } from "@/lib/docs-catalog";
import { cn } from "@/lib/utils";
import {
  defaultFields,
  makeRow,
  type Catalog,
  type ChannelGroup,
  type ChannelRow,
  type RuleDraft,
  type UpdateDraft,
} from "./draft";

function healthDotClass(health?: string) {
  if (health === "healthy") return "bg-status-healthy";
  if (health === "starting" || health === "degraded") return "bg-status-warning";
  if (health === "unhealthy" || health === "error") return "bg-destructive";
  return "bg-muted-foreground";
}

function ChannelFields({
  row,
  catalog,
  instanceOptions,
  onChange,
  onRemove,
  allowOverride,
}: {
  row: ChannelRow;
  catalog: Catalog;
  instanceOptions: SmartComboOption[];
  onChange: (row: ChannelRow) => void;
  onRemove: () => void;
  allowOverride: boolean;
}) {
  const { drivers, platforms } = catalog;
  const { lang, t } = useI18n();
  const [overrideOpen, setOverrideOpen] = React.useState(() =>
    Object.values(row.msgOverride).some((v) => String(v ?? "").trim() !== ""),
  );

  const platformName = drivers[row.instanceId]?.platform ?? "";
  const platformInfo = platforms.find((p) => p.platform === platformName);
  const platformDoc = getPlatformDoc(platformName);
  const choices = platformInfo?.channel_fields.filter((hint) => hint.choice) ?? [];
  const isStructured = choices.length > 0 || platformInfo?.channel_fields.some((hint) => hint.enum);

  const keyOptions = React.useMemo<SmartComboOption[]>(() => {
    return (platformInfo?.channel_fields ?? []).map((field) => ({
      value: field.key,
      label: field.key,
      description: field.label[lang],
      badge: field.required ? (lang === "zh" ? "必填" : "req") : undefined,
    }));
  }, [platformInfo, lang]);

  function updateField(index: number, patch: Partial<ChannelRow["fields"][number]>) {
    onChange({
      ...row,
      fields: row.fields.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    });
  }

  return (
    <FieldGroup className="gap-3 py-4 first:pt-0 last:pb-0">
      <div className="flex items-center gap-2">
        <SmartCombobox
          options={instanceOptions}
          value={row.instanceId}
          allowCustom
          customLabelPrefix={t("useCustomInstance")}
          placeholder={t("pickInstance")}
          ariaLabel={t("instanceLabel")}
          emptyText={t("commandEmpty")}
          onValueChange={(id) => {
            if (id !== row.instanceId)
              onChange({ ...row, instanceId: id, fields: defaultFields(id, catalog) });
          }}
        />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`${t("delete")}: ${row.instanceId || t("instanceLabel")}`}
          onClick={onRemove}
        >
          <Trash2Icon />
        </Button>
      </div>
      {row.fields.map((field, index) => {
        const hint = platformInfo?.channel_fields.find((item) => item.key === field.key);
        const description = platformDoc?.channelFieldDocs[field.key]?.[lang];
        return (
          <Field key={index} className="gap-1.5">
            <div className="grid gap-2 sm:grid-cols-[11rem_1fr]">
              {hint?.choice ? (
                <Select value={field.key} onValueChange={(key) => updateField(index, { key, value: "" })}>
                  <SelectTrigger aria-label={lang === "zh" ? "聊天类型" : "Chat Type"} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {choices.map((option) => (
                      <SelectItem key={option.key} value={option.key}>
                        {option.choice?.[lang]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : isStructured ? (
                <FieldLabel htmlFor={`${row.uid}-${index}`}>{hint?.label[lang] ?? field.key}</FieldLabel>
              ) : (
                <SmartCombobox
                  options={keyOptions}
                  value={field.key}
                  allowCustom
                  customLabelPrefix={t("useCustomKey")}
                  placeholder={t("pickFieldKey")}
                  emptyText={t("commandEmpty")}
                  ariaLabel={t("simChannelKey")}
                  onValueChange={(key) => updateField(index, { key })}
                />
              )}
              <div className="flex min-w-0 items-center gap-1">
                {hint?.enum ? (
                  <Select value={field.value} onValueChange={(value) => updateField(index, { value })}>
                    <SelectTrigger id={`${row.uid}-${index}`} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {hint.enum.map((value) => (
                        <SelectItem key={value} value={value}>
                          {value}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    id={`${row.uid}-${index}`}
                    aria-label={hint?.label[lang] || field.key || t("simChannelVal")}
                    value={field.value}
                    placeholder={
                      hint?.choice
                        ? `${hint.label[lang]} (${field.key})`
                        : hint?.placeholder || field.key || t("simChannelVal")
                    }
                    onChange={(event) => updateField(index, { value: event.target.value })}
                  />
                )}
                {row.fields.length > 1 && (!isStructured || !hint) && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`${t("delete")}: ${field.key}`}
                    onClick={() => onChange({ ...row, fields: row.fields.filter((_, i) => i !== index) })}
                  >
                    <XIcon />
                  </Button>
                )}
              </div>
            </div>
            {description && <FieldDescription>{description}</FieldDescription>}
          </Field>
        );
      })}
      <div className="flex flex-wrap items-center gap-1">
        {!isStructured && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onChange({ ...row, fields: [...row.fields, { key: "", value: "" }] })}
          >
            <PlusIcon data-icon="inline-start" />
            {t("addField")}
          </Button>
        )}
        {allowOverride && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-expanded={overrideOpen}
            aria-controls={`${row.uid}-overrides`}
            onClick={() => setOverrideOpen(!overrideOpen)}
          >
            {t("perChannelOverride")}
            <ChevronDownIcon
              data-icon="inline-end"
              className={cn("transition-transform", overrideOpen && "rotate-180")}
            />
          </Button>
        )}
        {platformDoc && (
          <DocsLinkButton
            className="ml-auto"
            slug={platformDoc.docSlug}
            variant="link"
            size="sm"
            label={`${platformDoc.short} ${t("openDocs")}`}
          />
        )}
      </div>
      {allowOverride && overrideOpen && (
        <FieldGroup id={`${row.uid}-overrides`} className="gap-3 border-l pl-4">
          <FieldDescription>{t("perChannelOverrideDesc")}</FieldDescription>
          <div className="grid gap-3 sm:grid-cols-2">
            {Object.entries({
              msg_format: "{user}: {msg}",
              webhook_title: "{user} @ {from}",
              webhook_avatar: "{user_avatar}",
            }).map(([key, placeholder]) => (
              <Field key={key} className={cn(key === "msg_format" && "sm:col-span-2")}>
                <FieldLabel htmlFor={`${row.uid}-${key}`}>{key}</FieldLabel>
                <Input
                  id={`${row.uid}-${key}`}
                  value={String(row.msgOverride[key] ?? "")}
                  placeholder={placeholder}
                  onChange={(event) =>
                    onChange({ ...row, msgOverride: { ...row.msgOverride, [key]: event.target.value } })
                  }
                />
              </Field>
            ))}
          </div>
        </FieldGroup>
      )}
    </FieldGroup>
  );
}

export function RoutingFields({
  draft,
  update,
  isNew,
  catalog,
}: {
  draft: RuleDraft;
  update: UpdateDraft;
  isNew: boolean;
  catalog: Catalog;
}) {
  const { t } = useI18n();
  const { drivers } = catalog;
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
  const connect = draft.type === "connect";
  const groups: ChannelGroup[] = connect ? ["channels"] : ["from", "to"];
  const titles = { channels: t("channelsSection"), from: t("fromSection"), to: t("toSection") };

  return (
    <FieldGroup>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field data-disabled={!isNew}>
          <div className="flex items-center gap-1">
            <FieldLabel htmlFor="nb-rule-id">{t("ruleIdLabel")}</FieldLabel>
            <ConfigHelpPopover title="id" description={t("ruleIdDetail")} docSlug="rules#规则-id" />
          </div>
          <Input
            id="nb-rule-id"
            placeholder="e.g. main_qq_discord"
            value={draft.id}
            disabled={!isNew}
            onChange={(event) => update({ id: event.target.value })}
          />
          <FieldDescription>{t("ruleIdHelper")}</FieldDescription>
        </Field>
        <Field>
          <FieldLabel id="nb-rule-type">{t("ruleTypeLabel")}</FieldLabel>
          <ToggleGroup
            aria-labelledby="nb-rule-type"
            type="single"
            variant="outline"
            value={draft.type}
            onValueChange={(type) => {
              if (type === "connect" || type === "forward") update({ type });
            }}
          >
            <ToggleGroupItem value="connect" className="flex-1" title="connect">
              <ArrowLeftRightIcon data-icon="inline-start" />
              {t("typeConnect")}
            </ToggleGroupItem>
            <ToggleGroupItem value="forward" className="flex-1" title="forward">
              <ArrowRightIcon data-icon="inline-start" />
              {t("typeForward")}
            </ToggleGroupItem>
          </ToggleGroup>
          <FieldDescription>{t(connect ? "connectExplain" : "forwardExplain")}</FieldDescription>
        </Field>
      </div>
      {groups.map((group) => {
        const rows = draft[group];
        const setRows = (next: ChannelRow[]) => update({ [group]: next });
        function add() {
          const id = Object.keys(drivers).find((id) => !rows.some((row) => row.instanceId === id));
          setRows([...rows, makeRow(id ?? "", catalog)]);
        }
        return (
          <React.Fragment key={group}>
            <Separator />
            <FieldSet className="min-w-0">
              <FieldLegend className="w-full">
                <span className="flex flex-wrap items-center gap-2">
                  {titles[group]}
                  <Badge variant="secondary">{rows.length}</Badge>
                  <Button type="button" variant="outline" size="sm" className="ml-auto" onClick={add}>
                    <PlusIcon data-icon="inline-start" />
                    {t("addChannel")}
                  </Button>
                </span>
              </FieldLegend>
              <div className="divide-y">
                {rows.map((row) => (
                  <ChannelFields
                    key={row.uid}
                    row={row}
                    catalog={catalog}
                    instanceOptions={instanceOptions}
                    allowOverride={connect}
                    onRemove={() => setRows(rows.filter((item) => item !== row))}
                    onChange={(next) => setRows(rows.map((item) => (item === row ? next : item)))}
                  />
                ))}
              </div>
            </FieldSet>
          </React.Fragment>
        );
      })}
    </FieldGroup>
  );
}
