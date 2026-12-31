import * as React from "react";
import { AlertCircleIcon, CodeIcon, FormInputIcon } from "lucide-react";
import { toast } from "sonner";
import { CodeEditor } from "@/components/code-editor";
import { DocsLinkButton } from "@/components/config-help";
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
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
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
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useI18n } from "@/context/i18n-context";
import { api, ApiError } from "@/lib/api";
import { parseConfig, stringifyConfig, type ConfigFormat } from "@/lib/config-format";
import type { DriverStatus, PlatformInfo, RuleObject } from "@/lib/types";
import { RoutingFields } from "@/pages/rules/channel-fields";
import { MatchFields, MessageFields } from "@/pages/rules/message-fields";
import { duplicateKey, fromDraft, invalidChannel, toDraft, type UpdateDraft } from "@/pages/rules/draft";

interface EditorProps {
  open: boolean;
  isNew: boolean;
  rule: RuleObject | null;
  rulesSha: string | null;
  rulesFormat?: ConfigFormat;
  drivers: Record<string, DriverStatus>;
  platforms: PlatformInfo[];
  onOpenChange: (open: boolean) => void;
  onSaved: () => Promise<void>;
}

export function RuleEditorSheet(props: EditorProps) {
  const { lang } = useI18n();
  const [discard, setDiscard] = React.useState(false);
  const [dirty, setDirty] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  function close() {
    setDirty(false);
    setDiscard(false);
    props.onOpenChange(false);
  }
  function requestClose() {
    if (busy) return;
    if (dirty) setDiscard(true);
    else close();
  }

  return (
    <Sheet open={props.open} onOpenChange={(open) => !open && requestClose()}>
      <SheetContent size="lg" className="gap-0">
        <EditorBody
          {...props}
          key={props.rule?.id ?? ""}
          busy={busy}
          setBusy={setBusy}
          markDirty={() => setDirty(true)}
          onCancel={requestClose}
          onClose={close}
        />
        <AlertDialog open={discard} onOpenChange={setDiscard}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {lang === "zh" ? "放弃未保存的更改？" : "Discard unsaved changes?"}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {lang === "zh"
                  ? "关闭后将丢失本次编辑的内容。"
                  : "Closing will discard your edits to this rule."}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{lang === "zh" ? "继续编辑" : "Keep editing"}</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={close}>
                {lang === "zh" ? "放弃更改" : "Discard changes"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </SheetContent>
    </Sheet>
  );
}

// The portal mounts one editor per opening. Live driver refreshes must not rehydrate a draft
// or advance the SHA against which this draft was created.
function EditorBody({
  rule,
  isNew,
  drivers,
  platforms,
  rulesFormat,
  rulesSha,
  onSaved,
  busy,
  setBusy,
  markDirty,
  onCancel,
  onClose,
}: EditorProps & {
  busy: boolean;
  setBusy: (value: boolean) => void;
  markDirty: () => void;
  onCancel: () => void;
  onClose: () => void;
}) {
  const { t, lang } = useI18n();
  const catalog = { drivers, platforms };
  const [base] = React.useState({ sha: rulesSha, format: rulesFormat ?? "json" });
  const [draft, setDraft] = React.useState(() => toDraft(rule, catalog));
  const [section, setSection] = React.useState("routing");
  const [source, setSource] = React.useState<string | null>(null);
  const [error, setError] = React.useState("");
  const [conflict, setConflict] = React.useState(false);
  const update: UpdateDraft = (patch) => {
    markDirty();
    setDraft((previous) => ({ ...previous, ...patch }));
  };

  function readSource(text: string) {
    const parsed = parseConfig(text, base.format);
    if (parsed.ok) return parsed.value as RuleObject;
    setError(`${t("syntaxInvalid")}: ${parsed.message}`);
    return null;
  }

  function readForm() {
    const invalid = invalidChannel(draft, catalog);
    if (invalid) {
      setSection("routing");
      setError(lang === "zh" ? `频道字段无效：${invalid}` : `Invalid channel field: ${invalid}`);
      return null;
    }
    const key = duplicateKey(draft);
    if (!key) return fromDraft(draft);
    setSection("routing");
    setError(
      lang === "zh" ? `重复的频道实例或字段：${key}` : `Duplicate channel instance or field: ${key}`,
    );
    return null;
  }

  function changeMode(value: string) {
    if (!value) return;
    setError("");
    setConflict(false);
    if (source === null) {
      const payload = readForm();
      if (payload) setSource(stringifyConfig(payload, base.format));
    } else {
      const parsed = readSource(source);
      if (!parsed) return;
      try {
        setDraft(toDraft(parsed, catalog));
        setSource(null);
      } catch (err) {
        setError(`${t("syntaxInvalid")}: ${err instanceof Error ? err.message : t("actionFailed")}`);
      }
    }
  }

  async function save(force = false) {
    setError("");
    setConflict(false);
    const payload = source === null ? readForm() : readSource(source);
    if (!payload) return;
    setBusy(true);
    try {
      const options = { expectedSha: base.sha, force };
      if (isNew) await api.createRule(payload, options);
      else await api.updateRule(String(rule?.id || payload.id || ""), payload, options);
      toast.success(t("ruleSaved"));
      await onSaved();
      onClose();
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

  return (
    <>
      <SheetHeader className="shrink-0 gap-1 border-b">
        <SheetTitle className="pr-10">{t(isNew ? "ruleEditorNew" : "ruleEditorEdit")}</SheetTitle>
        <SheetDescription>{t("ruleEditorDesc")}</SheetDescription>
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3">
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            aria-label={t("modeVisual")}
            disabled={busy}
            value={source === null ? "visual" : "source"}
            onValueChange={changeMode}
          >
            <ToggleGroupItem value="visual">
              <FormInputIcon data-icon="inline-start" />
              {t("modeVisual")}
            </ToggleGroupItem>
            <ToggleGroupItem value="source">
              <CodeIcon data-icon="inline-start" />
              {base.format.toUpperCase()}
            </ToggleGroupItem>
          </ToggleGroup>
          <DocsLinkButton slug="rules" variant="ghost" size="sm" />
        </div>
      </SheetHeader>
      {source === null ? (
        <Tabs className="min-h-0 flex-1 gap-0" value={section} onValueChange={setSection}>
          <TabsList variant="line" className="mx-4 my-2 shrink-0">
            <TabsTrigger value="routing">{lang === "zh" ? "频道" : "Channels"}</TabsTrigger>
            <TabsTrigger value="match">{lang === "zh" ? "过滤条件" : "Filters"}</TabsTrigger>
            <TabsTrigger value="message">{lang === "zh" ? "消息模板" : "Template"}</TabsTrigger>
          </TabsList>
          <ScrollArea
            key={section}
            className="min-h-0 flex-1 [&_[data-slot=scroll-area-viewport]>div]:!block"
          >
            <fieldset className="min-w-0 p-4 [overflow-wrap:anywhere]" disabled={busy}>
              <TabsContent value="routing">
                <RoutingFields catalog={catalog} isNew={isNew} draft={draft} update={update} />
              </TabsContent>
              <TabsContent value="match">
                <MatchFields draft={draft} update={update} />
              </TabsContent>
              <TabsContent value="message">
                <MessageFields draft={draft} update={update} />
              </TabsContent>
            </fieldset>
          </ScrollArea>
        </Tabs>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto p-4">
          <CodeEditor
            value={source}
            readOnly={busy}
            language={base.format}
            minHeight="min(52dvh, 420px)"
            maxHeight="65dvh"
            ariaLabel={`${base.format.toUpperCase()} editor`}
            onChange={(text) => {
              markDirty();
              setSource(text);
            }}
          />
        </div>
      )}
      {error && (
        <div className="max-h-[33dvh] shrink-0 overflow-auto p-4">
          <Alert variant="destructive">
            <AlertCircleIcon />
            <AlertTitle>{conflict ? t("conflictMsg") : t("actionFailed")}</AlertTitle>
            <AlertDescription className="[overflow-wrap:anywhere]">
              {conflict ? (
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      void onSaved();
                      onClose();
                    }}
                  >
                    {t("reloadLatest")}
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={busy}
                    onClick={() => void save(true)}
                  >
                    {t("forceOverwrite")}
                  </Button>
                </div>
              ) : (
                error
              )}
            </AlertDescription>
          </Alert>
        </div>
      )}
      <SheetFooter className="shrink-0 flex-row justify-end border-t pb-[max(1rem,env(safe-area-inset-bottom))]">
        <Button variant="outline" disabled={busy} onClick={onCancel}>
          {t("cancel")}
        </Button>
        <Button disabled={busy} onClick={() => void save()}>
          {busy && <Spinner data-icon="inline-start" />}
          {t(busy ? "saving" : "saveRule")}
        </Button>
      </SheetFooter>
    </>
  );
}
