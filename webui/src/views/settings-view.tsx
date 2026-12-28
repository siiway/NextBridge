import * as React from "react";
import {
  AlertCircleIcon,
  AlertTriangleIcon,
  CheckCircle2Icon,
  FileCode2Icon,
  MonitorIcon,
  MoonIcon,
  PaletteIcon,
  SlidersHorizontalIcon,
  SunIcon,
} from "lucide-react";
import { toast } from "sonner";
import { CodeEditor } from "@/components/code-editor";
import { ConfigHelpPopover, DocsLinkButton } from "@/components/config-help";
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
  CardAction,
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
  FieldSeparator,
  FieldTitle,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useAppData } from "@/context/app-data-context";
import { useI18n } from "@/context/i18n-context";
import { useTheme } from "@/context/theme-context";
import { api, ApiError } from "@/lib/api";
import { normalizeConfigFormat } from "@/lib/config-format";
import { HOT_CONFIG_DOCS, RAW_CONFIG_SECTIONS } from "@/lib/docs-catalog";

export function SettingsView() {
  const { lang, setLang, t } = useI18n();
  const { mode, systemScheme, setMode, motionEnabled, setMotionEnabled } = useTheme();
  const { data, refreshAll } = useAppData();

  const [hotValues, setHotValues] = React.useState<Record<string, unknown>>({
    command_prefix: "nb",
    send_timeout: 2,
    strict_echo_match: false,
    fuzzy_mention_match: false,
    mention_notify_control: true,
    sanitize_nickname: true,
  });
  const [savingHot, setSavingHot] = React.useState(false);

  const [rawDirty, setRawDirty] = React.useState(false);
  const [rawContent, setRawContent] = React.useState("");
  const [rawFormat, setRawFormat] = React.useState<string>(() => data.configFormat);
  const [rawPath, setRawPath] = React.useState("");
  const [rawSha, setRawSha] = React.useState<string | null>(null);
  const [rawBusy, setRawBusy] = React.useState(false);
  const [rawMessage, setRawMessage] = React.useState("");
  const [rawMessageKind, setRawMessageKind] = React.useState<"ok" | "err" | "warn">("ok");
  const [restartKeys, setRestartKeys] = React.useState<string[]>([]);

  React.useEffect(() => {
    const g = (data.config.global || {}) as Record<string, unknown>;
    setHotValues({
      command_prefix: String(g.command_prefix ?? "nb"),
      send_timeout: Number(g.send_timeout ?? 2),
      strict_echo_match: Boolean(g.strict_echo_match ?? false),
      fuzzy_mention_match: Boolean(g.fuzzy_mention_match ?? false),
      mention_notify_control: g.mention_notify_control !== false,
      sanitize_nickname: g.sanitize_nickname !== false,
    });
  }, [data.config]);

  async function loadRawConfig() {
    if (rawBusy) return;
    setRawBusy(true);
    setRawMessage("");
    try {
      const res = await api.getRawConfig();
      setRawContent(res.content);
      setRawFormat(res.format);
      setRawPath(res.path);
      setRawSha(res.sha256);
    } catch (err) {
      setRawMessageKind("err");
      setRawMessage(err instanceof Error ? err.message : t("actionFailed"));
    } finally {
      setRawBusy(false);
    }
  }

  async function saveHotConfig() {
    setSavingHot(true);
    try {
      await api.patchConfig(
        {
          command_prefix: String(hotValues.command_prefix ?? "").trim() || "nb",
          send_timeout: Number(hotValues.send_timeout) || 2,
          strict_echo_match: Boolean(hotValues.strict_echo_match),
          fuzzy_mention_match: Boolean(hotValues.fuzzy_mention_match),
          mention_notify_control: Boolean(hotValues.mention_notify_control),
          sanitize_nickname: Boolean(hotValues.sanitize_nickname),
        },
        { expectedSha: data.configSha },
      );
      toast.success(t("hotConfigSaved"));
      await refreshAll();
      // Keep unsaved edits and their original If-Match hash on a concurrent hot update.
      if (!rawDirty) setRawSha(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("actionFailed"));
    } finally {
      setSavingHot(false);
    }
  }

  async function validateRaw() {
    setRawBusy(true);
    setRawMessage("");
    try {
      const res = await api.validateRawConfig(rawContent);
      setRestartKeys(res.restart_keys);
      setRawMessageKind(res.restart_keys.length ? "warn" : "ok");
      setRawMessage(t("configValidOk"));
    } catch (err) {
      setRawMessageKind("err");
      if (err instanceof ApiError && err.details) {
        setRawMessage(`${err.message}: ${JSON.stringify(err.details)}`);
      } else {
        setRawMessage(err instanceof Error ? err.message : t("actionFailed"));
      }
    } finally {
      setRawBusy(false);
    }
  }

  async function saveRaw() {
    setRawBusy(true);
    setRawMessage("");
    try {
      const res = await api.putRawConfig(rawContent, {
        expectedSha: rawSha,
        applyReload: true,
      });
      setRawSha(res.sha256);
      setRawDirty(false);
      setRestartKeys(res.restart_keys);
      setRawMessageKind(res.restart_required ? "warn" : "ok");
      setRawMessage(
        res.restart_required
          ? `${t("configSavedOk")} · ${t("restartBannerTitle")}`
          : t("configSavedOk"),
      );
      toast.success(t("configSavedOk"));
      await refreshAll();
    } catch (err) {
      setRawMessageKind("err");
      if (err instanceof ApiError && err.details) {
        setRawMessage(`${err.message}: ${JSON.stringify(err.details)}`);
      } else {
        setRawMessage(err instanceof Error ? err.message : t("actionFailed"));
      }
    } finally {
      setRawBusy(false);
    }
  }

  const hotReloadAnchor =
    lang === "zh" ? "configuration#热重载" : "configuration#hot-reload";

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">{t("navSettings")}</h1>
          <p className="text-sm text-muted-foreground">{t("settingsDesc")}</p>
        </div>
        <DocsLinkButton slug="configuration" />
      </div>

      <Tabs
        defaultValue="appearance"
        className="gap-5"
        onValueChange={(tab) => {
          if (tab === "raw" && !rawSha) void loadRawConfig();
        }}
      >
        <TabsList className="max-sm:w-full max-sm:[&_svg]:hidden">
          <TabsTrigger value="appearance">
            <PaletteIcon data-icon="inline-start" />
            {t("tabAppearance")}
          </TabsTrigger>
          <TabsTrigger value="hot">
            <SlidersHorizontalIcon data-icon="inline-start" />
            {t("tabHotConfig")}
          </TabsTrigger>
          <TabsTrigger value="raw">
            <FileCode2Icon data-icon="inline-start" />
            {t("tabRawConfig")}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="appearance" className="app-tab-enter">
          <Card>
            <CardHeader>
              <CardTitle>{t("appearanceTitle")}</CardTitle>
              <CardDescription>{t("appearanceDesc")}</CardDescription>
            </CardHeader>
            <CardContent>
              <FieldGroup>
                <Field orientation="responsive">
                  <FieldContent>
                    <FieldTitle id="nb-theme-label">{t("themeLabel")}</FieldTitle>
                    <FieldDescription>
                      {t("themeSystem")} (
                      {systemScheme === "dark" ? t("currentlyDark") : t("currentlyLight")}
                      )
                    </FieldDescription>
                  </FieldContent>
                  <ToggleGroup
                    type="single"
                    aria-labelledby="nb-theme-label"
                    className="max-sm:*:flex-1 max-sm:[&_svg]:hidden"
                    variant="outline"
                    spacing={0}
                    value={mode}
                    onValueChange={(next) => {
                      if (next === "system" || next === "light" || next === "dark") {
                        setMode(next);
                      }
                    }}
                  >
                    <ToggleGroupItem value="system">
                      <MonitorIcon data-icon="inline-start" />
                      {t("themeSystem")}
                    </ToggleGroupItem>
                    <ToggleGroupItem value="light">
                      <SunIcon data-icon="inline-start" />
                      {t("themeLight")}
                    </ToggleGroupItem>
                    <ToggleGroupItem value="dark">
                      <MoonIcon data-icon="inline-start" />
                      {t("themeDark")}
                    </ToggleGroupItem>
                  </ToggleGroup>
                </Field>

                <FieldSeparator />

                <Field orientation="responsive">
                  <FieldContent>
                    <FieldTitle id="nb-lang-label">{t("langLabel")}</FieldTitle>
                  </FieldContent>
                  <ToggleGroup
                    type="single"
                    aria-labelledby="nb-lang-label"
                    variant="outline"
                    spacing={0}
                    value={lang}
                    onValueChange={(next) => {
                      if (next === "zh" || next === "en") setLang(next);
                    }}
                  >
                    <ToggleGroupItem value="zh">简体中文</ToggleGroupItem>
                    <ToggleGroupItem value="en">English</ToggleGroupItem>
                  </ToggleGroup>
                </Field>

                <FieldSeparator />

                <Field orientation="horizontal">
                  <FieldContent>
                    <FieldLabel htmlFor="nb-motion-switch">{t("motionLabel")}</FieldLabel>
                    <FieldDescription>{t("motionDesc")}</FieldDescription>
                  </FieldContent>
                  <Switch
                    id="nb-motion-switch"
                    checked={motionEnabled}
                    onCheckedChange={setMotionEnabled}
                  />
                </Field>
              </FieldGroup>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="hot" className="app-tab-enter">
          <Card>
            <CardHeader>
              <CardTitle>{t("hotConfigTitle")}</CardTitle>
              <CardDescription>{t("hotConfigDesc")}</CardDescription>
              <CardAction>
                <DocsLinkButton slug={hotReloadAnchor} size="sm" />
              </CardAction>
            </CardHeader>
            <CardContent>
              <FieldGroup>
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                  {HOT_CONFIG_DOCS.filter((d) => d.type !== "boolean").map((doc) => (
                    <Field key={doc.key}>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <FieldLabel htmlFor={`hot-${doc.key}`}>
                          {doc.label[lang]}
                        </FieldLabel>
                        <ConfigHelpPopover
                          title={doc.key}
                          description={doc.detail[lang]}
                          defaultValue={doc.defaultValue}
                          docSlug={hotReloadAnchor}
                        />
                      </div>
                      <Input
                        id={`hot-${doc.key}`}
                        type={doc.type === "number" ? "number" : "text"}
                        step={doc.type === "number" ? "0.5" : undefined}
                        className="font-mono text-sm"
                        value={String(hotValues[doc.key] ?? "")}
                        onChange={(e) =>
                          setHotValues((prev) => ({
                            ...prev,
                            [doc.key]:
                              doc.type === "number"
                                ? Number(e.target.value)
                                : e.target.value,
                          }))
                        }
                      />
                      <FieldDescription>{doc.short[lang]}</FieldDescription>
                    </Field>
                  ))}
                </div>

                <Separator />

                <div className="flex flex-col gap-3">
                  {HOT_CONFIG_DOCS.filter((d) => d.type === "boolean").map((doc) => (
                    <Field
                      key={doc.key}
                      orientation="horizontal"
                      className="rounded-lg border p-3.5"
                    >
                      <FieldContent>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <FieldLabel htmlFor={`hot-${doc.key}`}>
                            {doc.label[lang]}
                          </FieldLabel>
                          <Badge
                            variant="outline"
                            className="font-mono text-[10px] font-normal text-muted-foreground"
                          >
                            {doc.key}
                          </Badge>
                          <ConfigHelpPopover
                            title={doc.key}
                            description={doc.detail[lang]}
                            defaultValue={doc.defaultValue}
                            docSlug={hotReloadAnchor}
                          />
                        </div>
                        <FieldDescription>{doc.short[lang]}</FieldDescription>
                      </FieldContent>
                      <Switch
                        id={`hot-${doc.key}`}
                        checked={Boolean(hotValues[doc.key])}
                        onCheckedChange={(checked) =>
                          setHotValues((prev) => ({ ...prev, [doc.key]: checked }))
                        }
                      />
                    </Field>
                  ))}
                </div>
              </FieldGroup>
            </CardContent>
            <CardFooter>
              <Button disabled={savingHot} onClick={() => void saveHotConfig()}>
                {savingHot && <Spinner data-icon="inline-start" />}
                {savingHot ? t("saving") : t("saveHotConfig")}
              </Button>
            </CardFooter>
          </Card>
        </TabsContent>

        <TabsContent value="raw" className="app-tab-enter flex flex-col gap-5">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle>{t("rawConfigTitle")}</CardTitle>
                <Badge variant="outline" className="font-mono text-xs">
                  {rawFormat.toUpperCase()}
                </Badge>
              </div>
              <CardDescription>
                {t("rawConfigDesc")}
                {rawPath && (
                  <span className="mt-1 block break-all font-mono text-xs">{rawPath}</span>
                )}
              </CardDescription>
            </CardHeader>

            <CardContent className="flex flex-col gap-4">
              {restartKeys.length > 0 && (
                <Alert>
                  <AlertTriangleIcon />
                  <AlertTitle>{t("restartBannerTitle")}</AlertTitle>
                  <AlertDescription>
                    {t("restartBannerKeys")}{" "}
                    <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
                      {restartKeys.join(", ")}
                    </code>
                  </AlertDescription>
                </Alert>
              )}

              {rawMessage && (
                <Alert variant={rawMessageKind === "err" ? "destructive" : "default"}>
                  {rawMessageKind === "ok" ? (
                    <CheckCircle2Icon />
                  ) : rawMessageKind === "warn" ? (
                    <AlertTriangleIcon />
                  ) : (
                    <AlertCircleIcon />
                  )}
                  <AlertDescription className="break-words font-mono text-xs">
                    {rawMessage}
                  </AlertDescription>
                </Alert>
              )}

              {rawSha ? (
                <CodeEditor
                  value={rawContent}
                  readOnly={rawBusy}
                  onChange={(next) => {
                    setRawContent(next);
                    setRawDirty(true);
                  }}
                  language={normalizeConfigFormat(rawFormat, rawPath)}
                  minHeight="420px"
                  maxHeight="680px"
                  ariaLabel={t("rawConfigTitle")}
                />
              ) : rawBusy ? (
                <Spinner aria-label={t("loading")} />
              ) : null}
            </CardContent>

            <CardFooter className="flex flex-wrap gap-2">
              {!rawSha && !rawBusy && (
                <Button variant="outline" onClick={() => void loadRawConfig()}>{t("refresh")}</Button>
              )}
              <Button
                variant="outline"
                disabled={rawBusy || !rawSha}
                onClick={() => void validateRaw()}
              >
                {rawBusy ? (
                  <Spinner data-icon="inline-start" />
                ) : (
                  <CheckCircle2Icon data-icon="inline-start" />
                )}
                {t("validateOnly")}
              </Button>
              <Button disabled={rawBusy || !rawSha} onClick={() => void saveRaw()}>
                {rawBusy && <Spinner data-icon="inline-start" />}
                {rawBusy ? t("saving") : t("saveFullConfig")}
              </Button>
            </CardFooter>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t("refTitle")}</CardTitle>
              <CardDescription>{t("refDesc")}</CardDescription>
            </CardHeader>
            <CardContent>
              <Accordion type="single" collapsible className="w-full">
                {RAW_CONFIG_SECTIONS.map((sec) => (
                  <AccordionItem key={sec.key} value={sec.key}>
                    <AccordionTrigger className="hover:no-underline">
                      <span className="flex flex-wrap items-center gap-2 text-left">
                        <span className="font-mono text-xs font-semibold">
                          {sec.title[lang]}
                        </span>
                        <Badge
                          variant={sec.hotReload ? "secondary" : "outline"}
                          className="text-[10px] font-normal"
                        >
                          {sec.hotReload ? t("badgeHot") : t("badgeRestart")}
                        </Badge>
                      </span>
                    </AccordionTrigger>
                    <AccordionContent>
                      <div className="flex flex-col gap-2 pb-1 text-xs">
                        <p className="text-foreground">{sec.summary[lang]}</p>
                        <ul className="flex list-disc flex-col gap-1 pl-4 text-muted-foreground">
                          {sec.tips[lang].map((tip, i) => (
                            <li key={i}>{tip}</li>
                          ))}
                        </ul>
                        <div className="pt-1">
                          <DocsLinkButton
                            slug={sec.anchor[lang]}
                            variant="ghost"
                            size="sm"
                          />
                        </div>
                      </div>
                    </AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
