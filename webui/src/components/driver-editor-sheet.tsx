import * as React from "react";
import {
  AlertCircleIcon,
  BookOpenIcon,
  ChevronDownIcon,
  CodeIcon,
  EyeIcon,
  EyeOffIcon,
  FormInputIcon,
  GlobeIcon,
} from "lucide-react";
import { toast } from "sonner";
import { CodeEditor } from "@/components/code-editor";
import {
  ConfigHelpPopover,
  DocsLinkButton,
} from "@/components/config-help";
import { PlatformIcon } from "@/components/platform-icon";
import { SmartCombobox, type SmartComboOption } from "@/components/smart-combobox";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useI18n } from "@/context/i18n-context";
import { api } from "@/lib/api";
import {
  parseConfig,
  stringifyConfig,
  type ConfigFormat,
} from "@/lib/config-format";
import { getFieldDoc, getPlatformDoc } from "@/lib/docs-catalog";
import type { PlatformInfo } from "@/lib/types";
import { cn } from "@/lib/utils";

const SECRET_HINTS = [
  "password",
  "secret",
  "token",
  "api_key",
  "apikey",
  "access_key",
  "private_key",
  "credential",
  "webhook_url",
];

function isSecretKey(k: string): boolean {
  const lower = k.toLowerCase();
  return SECRET_HINTS.some((h) => lower.includes(h));
}

const PRIMARY_KEYS = new Set([
  "ws_url",
  "ws_token",
  "bot_token",
  "app_token",
  "webhook_url",
  "incoming_webhook_url",
  "app_id",
  "app_key",
  "app_secret",
  "robot_code",
  "signing_secret",
  "homeserver",
  "user_id",
  "password",
  "access_token",
  "auth_token",
  "api_url",
  "number",
  "server_url",
  "token",
  "api_key",
  "url",
  "method",
  "storage_dir",
  "protocol",
  "connection_mode",
  "send_method",
  "use_long_connection",
  "service_account_file",
  "service_account_json",
  "endpoint_url",
  "webhook_path",
]);

interface SchemaField {
  key: string;
  type: "string" | "number" | "boolean" | "enum" | "json";
  enumValues?: string[];
  required: boolean;
  defaultVal: unknown;
  description: string;
  isSecret: boolean;
}

function parseSchemaFields(info?: PlatformInfo): SchemaField[] {
  const schema = info?.config_schema as
    | { properties?: Record<string, Record<string, unknown>>; required?: string[] }
    | null
    | undefined;
  if (!schema?.properties) return [];
  const req = new Set(schema.required || []);
  return Object.entries(schema.properties).map(([key, prop]) => {
    let type: SchemaField["type"] = "string";
    let enumValues: string[] | undefined;
    if (Array.isArray(prop.enum)) {
      type = "enum";
      enumValues = prop.enum.map(String);
    } else if (prop.type === "boolean") {
      type = "boolean";
    } else if (prop.type === "integer" || prop.type === "number") {
      type = "number";
    } else if (prop.type === "object" || prop.type === "array") {
      type = "json";
    } else if (Array.isArray(prop.anyOf)) {
      const anyOf = prop.anyOf as Array<Record<string, unknown>>;
      const enumBranch = anyOf.find((x) => Array.isArray(x.enum));
      if (enumBranch && Array.isArray(enumBranch.enum)) {
        type = "enum";
        enumValues = enumBranch.enum.map(String);
      } else if (anyOf.some((x) => x.type === "boolean")) {
        type = "boolean";
      } else if (anyOf.some((x) => x.type === "integer" || x.type === "number")) {
        type = "number";
      }
    }
    return {
      key,
      type,
      enumValues,
      required: req.has(key),
      defaultVal: prop.default,
      description: String(prop.description || ""),
      isSecret: isSecretKey(key),
    };
  });
}

function DriverFieldControl({
  field,
  platform,
  value,
  jsonDraft,
  isNew,
  onChange,
}: {
  field: SchemaField;
  platform: string;
  value: unknown;
  jsonDraft?: string;
  isNew: boolean;
  onChange: (next: unknown) => void;
}) {
  const { lang, t } = useI18n();
  const [reveal, setReveal] = React.useState(false);
  const doc = getFieldDoc(platform, field.key);
  const platformDoc = getPlatformDoc(platform);
  const cur = value ?? field.defaultVal ?? "";
  const labelText = doc ? doc.label[lang] : field.key;
  const descText = doc ? doc.description[lang] : field.description;
  const defaultDisplay =
    doc?.defaultValue ??
    (field.defaultVal !== undefined && field.defaultVal !== "unset"
      ? JSON.stringify(field.defaultVal)
      : undefined);

  const labelRow = (
    <div className="flex flex-wrap items-center gap-1.5">
      <FieldLabel htmlFor={`drv-${field.key}`} className="flex-wrap gap-1.5">
        <span>{labelText}</span>
        <span className="font-mono text-xs font-normal text-muted-foreground">
          {field.key}
        </span>
        {field.required && <span className="text-destructive">*</span>}
      </FieldLabel>
      {(doc?.detail || doc?.example || defaultDisplay) && (
        <ConfigHelpPopover
          title={field.key}
          description={doc?.detail?.[lang] ?? descText}
          defaultValue={defaultDisplay}
          example={doc?.example}
          docSlug={platformDoc?.docSlug}
        />
      )}
    </div>
  );

  if (field.type === "boolean") {
    return (
      <Field orientation="horizontal" className="rounded-lg border p-3">
        <FieldContent className="min-w-0">
          {labelRow}
          {descText && <FieldDescription>{descText}</FieldDescription>}
        </FieldContent>
        <Switch
          id={`drv-${field.key}`}
          checked={Boolean(cur)}
          onCheckedChange={(checked) => onChange(checked)}
        />
      </Field>
    );
  }

  if (field.type === "enum" && field.enumValues) {
    // Prefix all options because Radix reserves the empty value for clearing.
    const items = field.enumValues.map((v) => ({
      value: v,
      label: doc?.enumDescriptions?.[v]
        ? `${v} — ${doc.enumDescriptions[v][lang]}`
        : v || t("noneOption"),
    }));
    return (
      <Field>
        {labelRow}
        <Select
          value={field.enumValues.includes(String(cur)) ? `enum:${cur}` : ""}
          onValueChange={(next) => onChange(next.slice("enum:".length))}
        >
          <SelectTrigger id={`drv-${field.key}`} className="w-full">
            <SelectValue placeholder={labelText} />
          </SelectTrigger>
          <SelectContent
            position="popper"
            align="start"
            className="w-(--radix-select-trigger-width)"
          >
            <SelectGroup>
              {items.map((item) => (
                <SelectItem key={item.value} value={`enum:${item.value}`}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        {descText && <FieldDescription>{descText}</FieldDescription>}
      </Field>
    );
  }

  if (field.type === "number") {
    return (
      <Field>
        {labelRow}
        <Input
          id={`drv-${field.key}`}
          type="number"
          className="font-mono text-sm"
          value={cur === "" || cur === "unset" ? "" : String(cur)}
          onChange={(e) => {
            const raw = e.target.value;
            onChange(raw === "" ? undefined : Number(raw));
          }}
        />
        {descText && <FieldDescription>{descText}</FieldDescription>}
      </Field>
    );
  }

  if (field.type === "json") {
    const jsonText = jsonDraft ?? JSON.stringify(value ?? field.defaultVal ?? {}, null, 2);
    const jsonErr = !parseConfig(jsonText, "json", { allowAnyRoot: true }).ok;
    return (
      <Field data-invalid={jsonErr || undefined}>
        {labelRow}
        <CodeEditor
          value={jsonText}
          language="json"
          compact
          allowAnyRoot
          minHeight="96px"
          maxHeight="220px"
          ariaLabel={labelText}
          onChange={onChange}
        />
        <FieldDescription>
          {jsonErr ? t("jsonInvalid") : descText}
        </FieldDescription>
      </Field>
    );
  }

  const stringVal = cur === "unset" ? "" : String(cur ?? "");

  if (field.isSecret) {
    return (
      <Field>
        {labelRow}
        <InputGroup>
          <InputGroupInput
            id={`drv-${field.key}`}
            type={reveal || stringVal === "***" ? "text" : "password"}
            className="font-mono text-sm"
            placeholder={doc?.example || ""}
            value={stringVal}
            onChange={(e) => onChange(e.target.value)}
          />
          <InputGroupAddon align="inline-end">
            <InputGroupButton
              type="button"
              size="icon-xs"
              onClick={() => setReveal((v) => !v)}
              aria-label={reveal ? t("hidePassword") : t("showPassword")}
            >
              {reveal ? <EyeOffIcon /> : <EyeIcon />}
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
        <FieldDescription>
          {!isNew ? `${t("secretKeepHint")}${descText ? ` · ${descText}` : ""}` : descText}
        </FieldDescription>
      </Field>
    );
  }

  return (
    <Field>
      {labelRow}
      <Input
        id={`drv-${field.key}`}
        className="font-mono text-sm"
        placeholder={doc?.example || ""}
        value={stringVal}
        onChange={(e) => onChange(e.target.value)}
      />
      {descText && <FieldDescription>{descText}</FieldDescription>}
    </Field>
  );
}

export function DriverEditorSheet({
  open,
  isNew,
  platform,
  instanceId,
  initialConfig,
  configSha,
  configFormat = "yaml",
  platforms,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  isNew: boolean;
  platform: string;
  instanceId: string;
  initialConfig: Record<string, unknown> | null;
  configSha: string | null;
  configFormat?: ConfigFormat;
  platforms: PlatformInfo[];
  onOpenChange: (open: boolean) => void;
  onSaved: () => Promise<void>;
}) {
  const { lang, t } = useI18n();
  const [selectedPlatform, setSelectedPlatform] = React.useState("qq");
  const [instId, setInstId] = React.useState("");
  const [values, setValues] = React.useState<Record<string, unknown>>({});
  const [jsonDrafts, setJsonDrafts] = React.useState<Record<string, string>>({});
  const [mode, setMode] = React.useState<"visual" | "json">("visual");
  const [rawCode, setRawCode] = React.useState(() => stringifyConfig({}, configFormat));
  const [advancedOpen, setAdvancedOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    if (open) {
      setError("");
      setMode("visual");
      setAdvancedOpen(false);
      setSelectedPlatform(platform || platforms[0]?.platform || "qq");
      setInstId(instanceId || "");
      const init = { ...(initialConfig || {}) };
      setValues(init);
      setJsonDrafts({});
      setRawCode(stringifyConfig(init, configFormat));
    }
  }, [open, platform, instanceId, initialConfig, platforms, configFormat]);

  const platformOptions = React.useMemo<SmartComboOption[]>(
    () =>
      platforms.map((p) => {
        const doc = getPlatformDoc(p.platform);
        return {
          value: p.platform,
          label: lang === "zh" ? p.name_zh : p.name_en,
          description: doc?.transport[lang] ?? p.platform,
          badge: p.platform,
          icon: <PlatformIcon platform={p.platform} className="size-4" />,
          keywords: `${p.name_zh} ${p.name_en} ${p.platform} ${doc?.transport.zh ?? ""} ${doc?.transport.en ?? ""}`,
        };
      }),
    [platforms, lang],
  );

  const platformInfo = platforms.find((p) => p.platform === selectedPlatform);
  const platformDoc = getPlatformDoc(selectedPlatform);
  const allFields = React.useMemo(() => parseSchemaFields(platformInfo), [platformInfo]);
  const primaryFields = allFields.filter(
    (f) => f.required || PRIMARY_KEYS.has(f.key),
  );
  const advancedFields = allFields.filter(
    (f) => !primaryFields.includes(f),
  );

  function renderField(field: SchemaField) {
    return (
      <DriverFieldControl
        key={`${selectedPlatform}-${field.key}`}
        field={field}
        platform={selectedPlatform}
        value={values[field.key]}
        jsonDraft={jsonDrafts[field.key]}
        isNew={isNew}
        onChange={(next) => {
          if (field.type === "json" && typeof next === "string") {
            setJsonDrafts((prev) => ({ ...prev, [field.key]: next }));
          } else {
            setValues((prev) => ({ ...prev, [field.key]: next }));
          }
        }}
      />
    );
  }

  // Preserve unfinished JSON across collapses, but never submit the previous valid value.
  function readDraft() {
    if (mode === "json" || allFields.length === 0) {
      const parsed = parseConfig(rawCode, configFormat);
      if (parsed.ok) return parsed.value as Record<string, unknown>;
      setError(`${t("syntaxInvalid")}: ${parsed.message}`);
      return null;
    }
    const draft = { ...values };
    for (const [key, raw] of Object.entries(jsonDrafts)) {
      const parsed = parseConfig(raw, "json", { allowAnyRoot: true });
      if (!parsed.ok) {
        setError(`${key}: ${t("jsonInvalid")}`);
        if (advancedFields.some((field) => field.key === key)) setAdvancedOpen(true);
        return null;
      }
      draft[key] = parsed.value;
    }
    return draft;
  }

  function handleModeChange(next: string) {
    if (next !== "visual" && next !== "json") return;
    if (next === mode) return;
    const draft = readDraft();
    if (!draft) return;
    if (next === "json" && allFields.length) {
      setRawCode(stringifyConfig(draft, configFormat));
    }
    setValues(draft);
    setJsonDrafts({});
    setError("");
    setMode(next);
  }

  async function onSave() {
    setError("");
    const cleanId = instId.trim();
    if (!cleanId) {
      setError(t("instanceIdRequired"));
      return;
    }
    const payload = readDraft();
    if (!payload) return;

    setBusy(true);
    try {
      await api.upsertDriver(selectedPlatform, cleanId, payload, {
        expectedSha: configSha,
      });
      toast.success(t("driverSaved"));
      await onSaved();
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("actionFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent size="lg" className="gap-0">
        <SheetHeader className="shrink-0 border-b pr-12 sm:pl-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <SheetTitle className="flex items-center gap-2">
                <PlatformIcon platform={selectedPlatform} className="size-5" />
                <span>{isNew ? t("driverEditorNew") : t("driverEditorEdit")}</span>
              </SheetTitle>
              <SheetDescription>{t("driverEditorDesc")}</SheetDescription>
            </div>
            {platformDoc && (
              <DocsLinkButton slug={platformDoc.docSlug} variant="outline" size="sm" />
            )}
          </div>
        </SheetHeader>

        <div className="nb-scroll-stable min-h-0 flex flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-4 py-5 [overflow-wrap:anywhere] sm:px-6">
          {error && (
            <Alert variant="destructive">
              <AlertCircleIcon />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          <FieldGroup className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field data-disabled={!isNew}>
              <FieldLabel htmlFor="nb-drv-platform">{t("platformLabel")}</FieldLabel>
              <SmartCombobox
                id="nb-drv-platform"
                options={platformOptions}
                value={selectedPlatform}
                disabled={!isNew}
                placeholder={t("pickPlatform")}
                emptyText={t("commandEmpty")}
                onValueChange={(nextPlat) => {
                  if (nextPlat && nextPlat !== selectedPlatform) {
                    setSelectedPlatform(nextPlat);
                    setValues({});
                    setError("");
                    setJsonDrafts({});
                    setRawCode(stringifyConfig({}, configFormat));
                  }
                }}
              />
            </Field>

            <Field data-disabled={!isNew} data-invalid={error === t("instanceIdRequired")}>
              <FieldLabel htmlFor="nb-drv-inst-id">{t("instanceLabel")}</FieldLabel>
              <Input
                id="nb-drv-inst-id"
                className="font-mono text-sm"
                placeholder="e.g. qq_main"
                aria-invalid={error === t("instanceIdRequired")}
                value={instId}
                disabled={!isNew}
                onChange={(e) => {
                  setInstId(e.target.value);
                  if (error === t("instanceIdRequired")) setError("");
                }}
              />
              <FieldDescription>{t("instanceIdHint")}</FieldDescription>
            </Field>
          </FieldGroup>

          {platformDoc && (
            <Alert>
              <BookOpenIcon />
              <AlertTitle className="flex flex-wrap items-center gap-2">
                <span>{t("platformGuideTitle")}</span>
                <Badge variant="outline" className="text-[10px] font-normal">
                  {platformDoc.transport[lang]}
                </Badge>
                {platformDoc.needsHttpServer && (
                  <Badge variant="secondary" className="gap-1 text-[10px] font-normal">
                    <GlobeIcon data-icon="inline-start" />
                    {t("needsHttpBadge")}
                  </Badge>
                )}
              </AlertTitle>
              <AlertDescription className="mt-1 flex flex-col gap-2 text-xs">
                <p>{platformDoc.summary[lang]}</p>
                {platformDoc.setupTips[lang].length > 0 && (
                  <ul className="flex list-disc flex-col gap-1 pl-4 text-muted-foreground">
                    {platformDoc.setupTips[lang].map((tip, i) => (
                      <li key={i}>{tip}</li>
                    ))}
                  </ul>
                )}
              </AlertDescription>
            </Alert>
          )}

          <Tabs value={mode} onValueChange={handleModeChange} className="gap-4">
            <TabsList>
              <TabsTrigger value="visual">
                <FormInputIcon data-icon="inline-start" />
                {t("modeVisual")}
              </TabsTrigger>
              <TabsTrigger value="json">
                <CodeIcon data-icon="inline-start" />
                {configFormat.toUpperCase()}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="json">
              <CodeEditor
                value={rawCode}
                onChange={setRawCode}
                language={configFormat}
                minHeight="340px"
                maxHeight="560px"
                ariaLabel={`${configFormat.toUpperCase()} editor`}
              />
            </TabsContent>

            <TabsContent value="visual" className="flex flex-col gap-5">
              {allFields.length === 0 ? (
                <CodeEditor
                  value={rawCode}
                  language={configFormat}
                  minHeight="260px"
                  maxHeight="520px"
                  ariaLabel={`${configFormat.toUpperCase()} editor`}
                  onChange={setRawCode}
                />
              ) : (
                <>
                  <FieldGroup className="gap-4">
                    {primaryFields.map(renderField)}
                  </FieldGroup>

                  {advancedFields.length > 0 && (
                    <Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen}>
                      <CollapsibleTrigger asChild>
                        <Button
                          type="button"
                          variant="outline"
                          className="w-full justify-between"
                        >
                          <span>
                            {t("advancedOptions")} ({advancedFields.length})
                          </span>
                          <ChevronDownIcon
                            data-icon="inline-end"
                            className={cn(
                              "transition-transform",
                              advancedOpen && "rotate-180",
                            )}
                          />
                        </Button>
                      </CollapsibleTrigger>
                      <CollapsibleContent>
                        <FieldGroup className="mt-4 gap-4 rounded-lg border bg-muted/20 p-4">
                          {advancedFields.map(renderField)}
                        </FieldGroup>
                      </CollapsibleContent>
                    </Collapsible>
                  )}
                </>
              )}
            </TabsContent>
          </Tabs>
        </div>

        <SheetFooter className="flex-row justify-end gap-2 shrink-0 border-t pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t("cancel")}
          </Button>
          <Button type="button" disabled={busy} onClick={() => void onSave()}>
            {busy && <Spinner data-icon="inline-start" />}
            {busy ? t("saving") : t("saveAndReload")}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
