import { useState } from "react";
import { EyeIcon, EyeOffIcon, RotateCcwIcon } from "lucide-react";
import { CodeEditor } from "@/components/code-editor";
import { ConfigHelpPopover } from "@/components/config-help";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useI18n } from "@/context/i18n-context";
import { parseConfig } from "@/lib/config-format";
import { getFieldDoc, getPlatformDoc } from "@/lib/docs-catalog";
import type { DriverConfig, SchemaField } from "./driver-schema";

interface FormProps {
  platform: string;
  initial: DriverConfig;
  values: DriverConfig;
  json: Record<string, string>;
  onChange: (key: string, value: unknown) => void;
  onJsonChange: (key: string, text: string) => void;
}

function formatDefaultValue(key: string, value: unknown) {
  if (typeof value === "number" && key === "max_file_size") {
    return `${value} (${Math.round(value / 1024 / 1024)} MB)`;
  }
  if (Array.isArray(value)) return value.join(", ");
  if (value && typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function SchemaControl({ field, form }: { field: SchemaField; form: FormProps }) {
  const { t, lang } = useI18n();
  const [revealed, setRevealed] = useState(false);
  const { key, kind, options, defaultValue } = field;
  const { platform, values, initial } = form;
  const doc = getFieldDoc(platform, key);
  const label = doc?.label[lang] ?? key;
  const description = doc?.description[lang] ?? field.description;
  const hasValue = Object.hasOwn(values, key);
  const value = hasValue ? values[key] : defaultValue;
  const text = value == null || value === "unset" ? "" : String(value);
  const schemaDefault =
    defaultValue !== undefined && defaultValue !== "unset"
      ? formatDefaultValue(key, defaultValue)
      : undefined;
  const defaultText = schemaDefault ?? doc?.defaultValue;
  const exampleText = doc?.example;
  const placeholder = exampleText
    ? `${t("examplePrefix")}${exampleText}`
    : defaultText
      ? `${t("defaultPrefix")}${defaultText}`
      : undefined;
  const change = (next: unknown) => form.onChange(key, next);
  const id = `drv-${key}`;
  const masked = initial[key] === "***";
  const hint = masked ? [t("secretKeepHint"), description].filter(Boolean).join(" · ") : description;
  const attributes = {
    id,
    "aria-describedby": hint ? `${id}-hint` : undefined,
    "aria-required": field.required,
  };
  const heading = (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      <FieldLabel htmlFor={id} className="min-w-0 flex-wrap">
        {label}
        {field.required && <span className="text-destructive">*</span>}
      </FieldLabel>
      {(doc?.detail || doc?.example || defaultText) && (
        <ConfigHelpPopover
          title={key}
          description={doc?.detail?.[lang] ?? description}
          defaultValue={defaultText}
          example={doc?.example}
          docSlug={getPlatformDoc(platform)?.docSlug}
        />
      )}
    </div>
  );
  const help = hint && <FieldDescription id={`${id}-hint`}>{hint}</FieldDescription>;
  const keyHint = <code className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{key}</code>;

  if (kind === "boolean") {
    return (
      <Field
        orientation="horizontal"
        className="items-center justify-between gap-4 rounded-lg border p-3"
      >
        <FieldContent className="min-w-0">
          {heading}
          {help}
          {keyHint}
        </FieldContent>
        <Switch
          {...attributes}
          checked={["true", "1", "yes"].includes(text.toLowerCase())}
          onCheckedChange={change}
        />
      </Field>
    );
  }

  if (kind === "json") {
    const raw = form.json[key] ?? JSON.stringify(value === undefined ? field.emptyJson : value, null, 2);
    const invalid = !parseConfig(raw, "json", { allowAnyRoot: true }).ok;
    return (
      <Field data-invalid={invalid || undefined}>
        {heading}
        <div id={id} tabIndex={-1} aria-invalid={invalid}>
          <CodeEditor
            compact
            allowAnyRoot
            language="json"
            value={raw}
            ariaLabel={label}
            minHeight="96px"
            maxHeight="220px"
            onChange={(next) => form.onJsonChange(key, next)}
          />
        </div>
        {invalid ? <FieldError>{t("jsonInvalid")}</FieldError> : help}
        {keyHint}
      </Field>
    );
  }

  function control() {
    if (options) {
      // Index keys preserve typed enum values (including empty strings, reserved by Radix).
      const index = options.findIndex((option) => option === value);
      return (
        <Select
          value={index < 0 ? "" : String(index)}
          onValueChange={(next) => change(options[Number(next)])}
        >
          <SelectTrigger {...attributes} className="w-full min-w-0">
            <SelectValue placeholder={label} />
          </SelectTrigger>
          <SelectContent position="popper" align="start" className="w-(--radix-select-trigger-width)">
            <SelectGroup>
              {options.map((option, i) => {
                const name = String(option);
                const detail = doc?.enumDescriptions?.[name]?.[lang];
                return (
                  <SelectItem key={i} value={String(i)}>
                    {name || t("noneOption")}
                    {detail && ` — ${detail}`}
                  </SelectItem>
                );
              })}
            </SelectGroup>
          </SelectContent>
        </Select>
      );
    }
    if (kind === "secret") {
      const restore = lang === "zh" ? "保留原密钥" : "Keep original secret";
      return (
        <InputGroup>
          <InputGroupInput
            {...attributes}
            type={revealed || text === "***" ? "text" : "password"}
            value={text}
            placeholder={placeholder}
            autoComplete="new-password"
            spellCheck={false}
            onFocus={(event) => {
              if (text === "***") event.target.select();
            }}
            onChange={(event) => change(event.target.value)}
          />
          <InputGroupAddon align="inline-end">
            {masked && text !== "***" && (
              <InputGroupButton
                size="icon-sm"
                title={restore}
                aria-label={restore}
                onClick={() => {
                  setRevealed(false);
                  change("***");
                }}
              >
                <RotateCcwIcon />
              </InputGroupButton>
            )}
            <InputGroupButton
              size="icon-sm"
              aria-label={t(revealed ? "hidePassword" : "showPassword")}
              aria-pressed={revealed}
              onClick={() => setRevealed(!revealed)}
            >
              {revealed ? <EyeOffIcon /> : <EyeIcon />}
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
      );
    }
    if (kind === "number") {
      return (
        <Input
          {...attributes}
          type="number"
          step="any"
          value={text}
          placeholder={placeholder}
          onChange={(event) =>
            change(event.target.value === "" ? undefined : event.target.valueAsNumber)
          }
        />
      );
    }
    return (
      <Input
        {...attributes}
        value={text}
        placeholder={placeholder}
        spellCheck={false}
        autoCapitalize="none"
        onChange={(event) => change(event.target.value)}
      />
    );
  }

  return (
    <Field>
      {heading}
      {control()}
      {help}
      {keyHint}
    </Field>
  );
}

export function SchemaFormRenderer({
  sections,
  ...form
}: FormProps & {
  sections: { title: string; fields: SchemaField[] }[];
}) {
  return (
    <FieldGroup>
      {sections
        .filter(({ fields }) => fields.length > 0)
        .map(({ title, fields }) => (
          <FieldSet key={title} className="min-w-0">
            <FieldLegend>{title}</FieldLegend>
            <FieldGroup>
              {fields.map((field) => (
                <SchemaControl key={field.key} field={field} form={form} />
              ))}
            </FieldGroup>
          </FieldSet>
        ))}
    </FieldGroup>
  );
}
