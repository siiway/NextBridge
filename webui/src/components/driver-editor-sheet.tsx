import { useMemo, useState } from "react";
import { AlertCircleIcon, CodeIcon, FormInputIcon, SlidersHorizontalIcon } from "lucide-react";
import { toast } from "sonner";
import { CodeEditor } from "@/components/code-editor";
import { DocsLinkButton } from "@/components/config-help";
import { PlatformIcon } from "@/components/platform-icon";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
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
import { useI18n } from "@/context/i18n-context";
import { api, ApiError } from "@/lib/api";
import { parseConfig, stringifyConfig, type ConfigFormat } from "@/lib/config-format";
import { getPlatformDoc } from "@/lib/docs-catalog";
import type { PlatformInfo } from "@/lib/types";
import { DriverIdentity, PlatformGuide } from "@/pages/runtime/driver-identity";
import { groupFields, schemaFields, type DriverConfig } from "@/pages/runtime/driver-schema";
import { SchemaFormRenderer } from "@/pages/runtime/schema-form-renderer";

interface DriverEditorProps {
  open: boolean;
  isNew: boolean;
  platform: string;
  instanceId: string;
  initialConfig: DriverConfig | null;
  configSha: string | null;
  configFormat?: ConfigFormat;
  platforms: PlatformInfo[];
  onOpenChange: (open: boolean) => void;
  onSaved: () => Promise<void>;
}

export function DriverEditorSheet(props: DriverEditorProps) {
  return props.open ? <EditorSession {...props} /> : null;
}

function EditorSession({
  isNew,
  platform,
  instanceId,
  initialConfig,
  configFormat = "yaml",
  configSha,
  platforms,
  onOpenChange,
  onSaved,
}: DriverEditorProps) {
  const { t, lang } = useI18n();
  const [selected, setSelected] = useState(platform || platforms[0]?.platform || "qq");
  const [id, setId] = useState(instanceId);
  const [invalidId, setInvalidId] = useState(false);
  const [values, setValues] = useState<DriverConfig>(initialConfig ?? {});
  const [json, setJson] = useState<Record<string, string>>({});
  const [raw, setRaw] = useState(() => stringifyConfig(values, configFormat));
  const [mode, setMode] = useState<"visual" | "advanced" | "source">("visual");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const info = platforms.find((item) => item.platform === selected);
  const fields = useMemo(() => schemaFields(info), [info]);
  const doc = getPlatformDoc(selected);
  const groups = groupFields(selected, fields, values);
  const advancedCount = groups.network.length + groups.options.length;
  const source = !fields.length || mode === "source";
  const needsHttp =
    selected === "qq"
      ? values.connection_mode === "reverse"
      : selected === "feishu"
        ? values.use_long_connection === false
        : !!doc?.needsHttpServer;

  function selectPlatform(next: string) {
    if (!next || next === selected) return;
    setSelected(next);
    setMode("visual");
    setValues({});
    setJson({});
    setRaw(stringifyConfig({}, configFormat));
    setError("");
  }

  function showField(key: string) {
    if (source || !fields.some((field) => field.key === key)) return;
    setMode(groups.connection.some((field) => field.key === key) ? "visual" : "advanced");
    requestAnimationFrame(() => document.getElementById(`drv-${key}`)?.focus());
  }

  // Only parse at the form/source boundary or on submit. Partial JSON must survive section changes.
  function readDraft(): DriverConfig | null {
    if (source) {
      const parsed = parseConfig(raw, configFormat);
      if (parsed.ok) return parsed.value as DriverConfig;
      setError(`${t("syntaxInvalid")}: ${parsed.message}`);
      return null;
    }
    const draft = { ...values };
    for (const [key, text] of Object.entries(json)) {
      const parsed = parseConfig(text, "json", { allowAnyRoot: true });
      if (!parsed.ok) {
        setError(`${key}: ${t("jsonInvalid")}`);
        showField(key);
        return null;
      }
      draft[key] = parsed.value;
    }
    return draft;
  }

  function selectMode(next: string) {
    if (next !== "visual" && next !== "advanced" && next !== "source") return;
    if (next === mode) return;
    if (source || next === "source") {
      const draft = readDraft();
      if (!draft) return;
      if (next === "source") setRaw(stringifyConfig(draft, configFormat));
      setValues(draft);
      setJson({});
    }
    setError("");
    setMode(next);
  }

  async function save() {
    if (saving) return;
    setError("");
    if (!id.trim()) {
      setInvalidId(true);
      document.getElementById("nb-drv-inst-id")?.focus();
      return;
    }
    const draft = readDraft();
    if (!draft) return;
    setSaving(true);
    try {
      await api.upsertDriver(selected, id.trim(), draft, { expectedSha: configSha, createOnly: isNew });
      toast.success(t("driverSaved"));
      await onSaved();
      onOpenChange(false);
    } catch (failure) {
      if (failure instanceof ApiError && Array.isArray(failure.details) && failure.details.length) {
        // Pydantic includes raw inputs in its exception string. Only display field paths and messages.
        const { loc, msg } = failure.details[0];
        if (loc?.length) showField(String(loc[0]));
        setError([loc?.join("."), msg].filter(Boolean).join(": ") || t("actionFailed"));
      } else {
        setError(failure instanceof Error ? failure.message : t("actionFailed"));
      }
    } finally {
      setSaving(false);
    }
  }

  const form = {
    platform: selected,
    values,
    json,
    initial: initialConfig ?? {},
    onChange: (key: string, value: unknown) => {
      setError("");
      setValues((prev) => ({ ...prev, [key]: value }));
    },
    onJsonChange: (key: string, text: string) => {
      setError("");
      setJson((prev) => ({ ...prev, [key]: text }));
    },
  };
  const code = (
    <CodeEditor
      value={raw}
      language={configFormat}
      ariaLabel={`${configFormat.toUpperCase()} editor`}
      minHeight="300px"
      maxHeight="560px"
      onChange={(next) => {
        setError("");
        setRaw(next);
      }}
    />
  );
  return (
    <Sheet open onOpenChange={(open) => !saving && onOpenChange(open)}>
      <SheetContent size="lg" className="gap-0 [overflow-wrap:anywhere]" showCloseButton={!saving}>
        <SheetHeader className="shrink-0 gap-1 pr-12">
          <SheetTitle className="flex items-center gap-2">
            <PlatformIcon platform={selected} className="size-5" />
            {t(isNew ? "driverEditorNew" : "driverEditorEdit")}
          </SheetTitle>
          <SheetDescription>{t("driverEditorDesc")}</SheetDescription>
        </SheetHeader>
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
          className="flex min-h-0 flex-1 flex-col"
          aria-busy={saving}
        >
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-2" inert={saving}>
            <div className="flex min-w-0 flex-col gap-4 pb-4">
              <DriverIdentity
                isNew={isNew}
                platforms={platforms}
                platform={selected}
                instanceId={id}
                invalid={invalidId}
                onPlatformChange={selectPlatform}
                onInstanceChange={(next) => {
                  setId(next);
                  setInvalidId(false);
                }}
              />
              <PlatformGuide key={selected} platform={selected} expanded={isNew} needsHttp={needsHttp} />
              {!fields.length ? (
                code
              ) : (
                <Tabs value={mode} onValueChange={selectMode} className="min-w-0 gap-4">
                  <TabsList className="h-auto flex-wrap justify-start">
                    <TabsTrigger value="visual">
                      <FormInputIcon data-icon="inline-start" />
                      {t("modeVisual")}
                    </TabsTrigger>
                    {advancedCount > 0 && (
                      <TabsTrigger value="advanced">
                        <SlidersHorizontalIcon data-icon="inline-start" />
                        {t("advancedOptions")} ({advancedCount})
                      </TabsTrigger>
                    )}
                    <TabsTrigger value="source">
                      <CodeIcon data-icon="inline-start" />
                      {configFormat.toUpperCase()}
                    </TabsTrigger>
                  </TabsList>
                  <TabsContent value="visual">
                    <SchemaFormRenderer
                      {...form}
                      sections={[
                        {
                          title: lang === "zh" ? "连接与认证" : "Connection and authentication",
                          fields: groups.connection,
                        },
                      ]}
                    />
                  </TabsContent>
                  <TabsContent value="advanced">
                    <SchemaFormRenderer
                      {...form}
                      sections={[
                        {
                          title: lang === "zh" ? "网络与传输" : "Network and transfers",
                          fields: groups.network,
                        },
                        {
                          title: lang === "zh" ? "平台选项" : "Platform options",
                          fields: groups.options,
                        },
                      ]}
                    />
                  </TabsContent>
                  <TabsContent value="source">{code}</TabsContent>
                </Tabs>
              )}
            </div>
          </div>
          <SheetFooter className="shrink-0 border-t pb-[max(1rem,env(safe-area-inset-bottom))]">
            {error && (
              <Alert variant="destructive" className="max-h-[20dvh] overflow-auto">
                <AlertCircleIcon />
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <div className="flex flex-wrap items-center justify-end gap-2">
              {doc && <DocsLinkButton className="mr-auto" slug={doc.docSlug} size="sm" />}
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={() => onOpenChange(false)}
              >
                {t("cancel")}
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Spinner data-icon="inline-start" />}
                {t(saving ? "saving" : "saveAndReload")}
              </Button>
            </div>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
