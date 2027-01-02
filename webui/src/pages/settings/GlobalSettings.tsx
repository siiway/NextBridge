import { useState } from "react";
import { RotateCcwIcon, SaveIcon } from "lucide-react";
import { ConfigHelpPopover } from "@/components/config-help";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/context/i18n-context";
import { parseConfig, stringifyConfig } from "@/lib/config-format";
import { GLOBAL_CONFIG_SECTIONS, type GlobalFieldDoc } from "./global-config";
import { readGlobalValue, type Configuration } from "./useConfiguration";

function formatDefault(field: GlobalFieldDoc) {
  if (field.defaultValue === undefined) return undefined;
  if (Array.isArray(field.defaultValue)) {
    return field.defaultValue.length ? field.defaultValue.join(", ") : undefined;
  }
  if (field.defaultValue === null || field.defaultValue === "") return undefined;
  if (typeof field.defaultValue === "object") return JSON.stringify(field.defaultValue);
  return String(field.defaultValue);
}

function displayDefault(field: GlobalFieldDoc) {
  if (field.path === "max_file_size" && typeof field.defaultValue === "number") {
    return `${field.defaultValue} (${Math.round(field.defaultValue / 1024 / 1024)} MB)`;
  }
  return formatDefault(field);
}

function GlobalField({
  field,
  value,
  saving,
  onChange,
}: {
  field: GlobalFieldDoc;
  value: unknown;
  saving: boolean;
  onChange: (next: unknown) => void;
}) {
  const { t, lang } = useI18n();
  const id = `global-${field.path.replaceAll(".", "-")}`;
  const [text, setText] = useState("");
  const [json, setJson] = useState(() =>
    field.kind === "json" ? stringifyConfig(value ?? field.defaultValue ?? {}, "json") : "",
  );
  const [jsonError, setJsonError] = useState(false);
  const label = field.label[lang];
  const description = field.description?.[lang];
  const defaultText = displayDefault(field);
  const help = description && <FieldDescription id={`${id}-hint`}>{description}</FieldDescription>;

  if (field.kind === "boolean") {
    return (
      <Field orientation="horizontal" className="justify-between rounded-lg border p-3">
        <FieldContent className="min-w-0 gap-1">
          <div className="flex flex-wrap items-center gap-1">
            <FieldLabel htmlFor={id}>{label}</FieldLabel>
            {(description || defaultText) && (
              <ConfigHelpPopover
                title={field.path}
                description={description ?? label}
                defaultValue={defaultText}
              />
            )}
          </div>
          {help}
          <code className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{field.path}</code>
        </FieldContent>
        <Switch
          id={id}
          aria-describedby={description ? `${id}-hint` : undefined}
          disabled={saving}
          checked={Boolean(value ?? field.defaultValue)}
          onCheckedChange={onChange}
        />
      </Field>
    );
  }

  if (field.kind === "select" || field.kind === "nullable-select") {
    const options = field.options ?? [];
    const current = value == null ? "" : String(value);
    const index = options.findIndex(
      (option) => option === current || option.toLowerCase() === current.toLowerCase(),
    );
    const selectValue = index >= 0 ? String(index) : "";
    return (
      <Field>
        <div className="flex flex-wrap items-center gap-1">
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          <ConfigHelpPopover
            title={field.path}
            description={description ?? label}
            defaultValue={defaultText}
          />
        </div>
        <Select
          value={selectValue}
          disabled={saving}
          onValueChange={(next) => {
            const selected = options[Number(next)];
            onChange(field.kind === "nullable-select" && selected === "__null__" ? null : selected);
          }}
        >
          <SelectTrigger id={id} className="w-full">
            <SelectValue placeholder={label} />
          </SelectTrigger>
          <SelectContent position="popper" align="start" className="w-(--radix-select-trigger-width)">
            <SelectGroup>
              {field.kind === "nullable-select" && (
                <SelectItem value="__null__">{t("noneOption")}</SelectItem>
              )}
              {options.map((option, optionIndex) => (
                <SelectItem key={option} value={String(optionIndex)}>
                  {option}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        {help}
        <code className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{field.path}</code>
      </Field>
    );
  }

  if (field.kind === "list") {
    return (
      <Field>
        <div className="flex flex-wrap items-center gap-1">
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          <ConfigHelpPopover
            title={field.path}
            description={description ?? label}
            defaultValue={defaultText}
          />
        </div>
        <Input
          id={id}
          disabled={saving}
          placeholder={`${t("listHint")}${defaultText ? ` · ${t("defaultPrefix")}${defaultText}` : ""}`}
          value={text || (Array.isArray(value) ? value.join(", ") : "")}
          onChange={(event) => {
            const next = event.target.value;
            setText(next);
            onChange(
              next
                .split(",")
                .map((item) => item.trim())
                .filter(Boolean),
            );
          }}
        />
        {help}
        <code className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{field.path}</code>
      </Field>
    );
  }

  if (field.kind === "json") {
    const raw =
      json || stringifyConfig(value ?? field.defaultValue ?? {}, "json");
    return (
      <Field data-invalid={jsonError || undefined}>
        <div className="flex flex-wrap items-center gap-1">
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          <ConfigHelpPopover
            title={field.path}
            description={description ?? label}
            defaultValue={defaultText}
          />
        </div>
        <Textarea
          id={id}
          disabled={saving}
          className="min-h-28 font-mono text-xs"
          placeholder={t("jsonHint")}
          value={raw}
          onChange={(event) => {
            const next = event.target.value;
            setJson(next);
            const parsed = parseConfig(next, "json", { allowAnyRoot: true });
            setJsonError(!parsed.ok);
            if (parsed.ok) onChange(parsed.value);
          }}
        />
        {jsonError ? (
          <FieldDescription className="text-destructive">{t("jsonInvalid")}</FieldDescription>
        ) : (
          help
        )}
        <code className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{field.path}</code>
      </Field>
    );
  }

  if (field.kind === "secret") {
    const current = typeof value === "string" ? value : "";
    return (
      <Field>
        <div className="flex flex-wrap items-center gap-1">
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          <ConfigHelpPopover title={field.path} description={description ?? label} />
        </div>
        <Input
          id={id}
          type="password"
          disabled={saving}
          autoComplete="new-password"
          spellCheck={false}
          value={current}
          placeholder="***"
          onChange={(event) => onChange(event.target.value)}
        />
        {help}
        <code className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{field.path}</code>
      </Field>
    );
  }

  if (field.kind === "number" || field.kind === "nullable-number") {
    const current =
      value === null || value === undefined ? "" : typeof value === "string" ? value : String(value);
    return (
      <Field>
        <div className="flex flex-wrap items-center gap-1">
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          <ConfigHelpPopover
            title={field.path}
            description={description ?? label}
            defaultValue={defaultText}
          />
        </div>
        <Input
          id={id}
          type="number"
          min={field.min}
          max={field.max}
          disabled={saving}
          placeholder={
            field.kind === "nullable-number"
              ? t("nullableHint")
              : defaultText
                ? `${t("defaultPrefix")}${defaultText}`
                : undefined
          }
          value={current}
          onChange={(event) => {
            const next = event.target.value;
            if (next === "") {
              onChange(field.kind === "nullable-number" ? null : undefined);
            } else {
              onChange(event.target.valueAsNumber);
            }
          }}
        />
        {help}
        <code className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{field.path}</code>
      </Field>
    );
  }

  const current = value === null || value === undefined ? "" : String(value);
  return (
    <Field>
      <div className="flex flex-wrap items-center gap-1">
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <ConfigHelpPopover
          title={field.path}
          description={description ?? label}
          defaultValue={defaultText}
          example={field.placeholder}
        />
      </div>
      <Input
        id={id}
        disabled={saving}
        spellCheck={false}
        autoCapitalize="none"
        value={current}
        placeholder={
          field.placeholder
            ? `${t("examplePrefix")}${field.placeholder}`
            : field.kind === "nullable-text"
              ? t("nullableHint")
              : defaultText
                ? `${t("defaultPrefix")}${defaultText}`
                : undefined
        }
        onChange={(event) => {
          const next = event.target.value;
          onChange(field.kind === "nullable-text" && next === "" ? null : next);
        }}
      />
      {help}
      <code className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{field.path}</code>
    </Field>
  );
}

export function GlobalSettings({
  global,
  resetToken,
}: {
  global: Configuration["global"];
  resetToken: string;
}) {
  const { t, lang } = useI18n();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void global.save();
      }}
    >
      <Card aria-busy={global.saving}>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <div className="flex flex-col gap-1">
            <CardTitle>{t("globalConfigTitle")}</CardTitle>
            <CardDescription>{t("globalConfigDesc")}</CardDescription>
          </div>
          {global.dirty && <Badge variant="warning">{lang === "zh" ? "未保存" : "Unsaved"}</Badge>}
        </CardHeader>
        <CardContent>
          <FieldGroup>
            {GLOBAL_CONFIG_SECTIONS.map((section) => (
              <div key={section.key} className="flex flex-col gap-4">
                <h3 className="text-sm font-medium">{section.title[lang]}</h3>
                <div className="grid gap-4 sm:grid-cols-2">
                  {section.fields.map((field) => (
                    <GlobalField
                      key={`${field.path}:${resetToken}`}
                      field={field}
                      value={readGlobalValue(global.values, field.path)}
                      saving={global.saving}
                      onChange={(next) => global.edit(field.path, next)}
                    />
                  ))}
                </div>
              </div>
            ))}
          </FieldGroup>
        </CardContent>
        <CardFooter className="flex-wrap gap-2">
          {global.dirty && (
            <Badge variant="warning" className="mr-auto">
              {lang === "zh" ? "未保存" : "Unsaved"}
            </Badge>
          )}
          <Button type="submit" disabled={global.saving || !global.dirty}>
            {global.saving ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <SaveIcon data-icon="inline-start" />
            )}
            {t(global.saving ? "saving" : "saveGlobalConfig")}
          </Button>
          {global.dirty && (
            <Button
              type="button"
              variant="outline"
              disabled={global.saving}
              onClick={global.reset}
            >
              <RotateCcwIcon data-icon="inline-start" />
              {t("cancel")}
            </Button>
          )}
        </CardFooter>
      </Card>
    </form>
  );
}
