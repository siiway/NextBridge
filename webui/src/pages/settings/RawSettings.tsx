import {
  AlertCircleIcon,
  AlertTriangleIcon,
  CheckCircle2Icon,
  RefreshCwIcon,
  SaveIcon,
  ShieldAlertIcon,
} from "lucide-react";
import { CodeEditor } from "@/components/code-editor";
import { DocsLinkButton } from "@/components/config-help";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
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
import { Spinner } from "@/components/ui/spinner";
import { useI18n } from "@/context/i18n-context";
import { normalizeConfigFormat } from "@/lib/config-format";
import { RAW_CONFIG_SECTIONS } from "@/lib/docs-catalog";
import type { Configuration } from "./useConfiguration";

function ConfigReference() {
  const { t, lang } = useI18n();
  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>{t("refTitle")}</CardTitle>
        <CardDescription>{t("refDesc")}</CardDescription>
      </CardHeader>
      <CardContent>
        <Accordion type="multiple">
          {RAW_CONFIG_SECTIONS.map((section) => (
            <AccordionItem key={section.key} value={section.key}>
              <AccordionTrigger>
                <span className="flex min-w-0 flex-wrap items-center gap-2 [overflow-wrap:anywhere]">
                  {section.title[lang]}
                  <Badge variant={section.hotReload ? "success" : "outline"}>
                    {t(section.hotReload ? "badgeHot" : "badgeRestart")}
                  </Badge>
                </span>
              </AccordionTrigger>
              <AccordionContent>
                <div className="flex flex-col items-start gap-2 text-sm [overflow-wrap:anywhere]">
                  <p>{section.summary[lang]}</p>
                  <ul className="flex list-disc flex-col gap-1 pl-4 text-muted-foreground">
                    {section.tips[lang].map((tip) => (
                      <li key={tip}>{tip}</li>
                    ))}
                  </ul>
                  <DocsLinkButton slug={section.anchor[lang]} variant="ghost" size="sm" />
                </div>
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </CardContent>
    </Card>
  );
}

function ReloadFile({
  dirty,
  pending,
  onReload,
  discardText,
}: {
  dirty: boolean;
  pending: boolean;
  onReload: () => void;
  discardText: string;
}) {
  const { t } = useI18n();
  const button = (
    <Button variant="outline" size="sm" disabled={pending} onClick={dirty ? undefined : onReload}>
      <RefreshCwIcon data-icon="inline-start" />
      {t("refresh")}
    </Button>
  );
  if (!dirty) return button;
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{button}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("reloadLatest")}</AlertDialogTitle>
          <AlertDialogDescription>{discardText}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onReload}>
            {t("reloadLatest")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function FileFeedback({ feedback }: Pick<Configuration["raw"], "feedback">) {
  const { t } = useI18n();
  if (!feedback) return null;
  const { kind, message, restartKeys } = feedback;
  const Icon =
    kind === "destructive" ? AlertCircleIcon : kind === "warning" ? AlertTriangleIcon : CheckCircle2Icon;
  return (
    <Alert variant={kind} className="[overflow-wrap:anywhere]">
      <Icon />
      <AlertTitle className="whitespace-pre-wrap">{message}</AlertTitle>
      {kind === "warning" && (
        <AlertDescription>
          <p>{t("restartBannerTitle")}</p>
          {Boolean(restartKeys?.length) && (
            <p>
              {t("restartBannerKeys")} <code>{restartKeys?.join(", ")}</code>
            </p>
          )}
        </AlertDescription>
      )}
    </Alert>
  );
}

export function RawSettings({ raw }: { raw: Configuration["raw"] }) {
  const { t, lang } = useI18n();
  const { pending, file } = raw;
  const disabled = Boolean(pending) || !file?.sha256;
  const heightKey = file?.path ?? "raw";
  return (
    <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(19rem,30%)]">
      <Card className="min-w-0" aria-busy={Boolean(pending)}>
        <CardHeader className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>{t("rawConfigTitle")}</CardTitle>
            {raw.dirty && <Badge variant="warning">{lang === "zh" ? "未保存" : "Unsaved"}</Badge>}
            <div className="ml-auto">
              <ReloadFile
                dirty={raw.dirty}
                pending={Boolean(pending)}
                onReload={raw.load}
                discardText={lang === "zh" ? "重新读取完整配置文件会丢弃未保存的更改。" : "Reloading the configuration file will discard your unsaved changes."}
              />
            </div>
          </div>
          {file && (
            <CardDescription className="break-all font-mono text-xs">{file.path}</CardDescription>
          )}
        </CardHeader>
        <CardContent className="flex min-w-0 flex-col gap-3">
          <Alert variant="warning" role="note">
            <ShieldAlertIcon />
            <AlertDescription>{t("rawConfigDesc")}</AlertDescription>
          </Alert>
          {file ? (
            <CodeEditor
              key={heightKey}
              value={raw.content}
              onChange={raw.edit}
              readOnly={Boolean(pending)}
              language={normalizeConfigFormat(file.format, file.path)}
              ariaLabel={t("rawConfigTitle")}
              resizable
              defaultHeight="min(50dvh, 520px)"
              minHeight="min(32dvh, 320px)"
              maxHeight="min(58dvh, 680px)"
            />
          ) : (
            pending === "read" && (
              <div role="status" className="flex min-h-36 items-center justify-center gap-2">
                <Spinner />
                {t("loading")}
              </div>
            )
          )}
          <FileFeedback feedback={raw.feedback} />
        </CardContent>
        <CardFooter className="flex-wrap gap-2">
          <Button variant="outline" disabled={disabled} onClick={raw.validate}>
            {pending === "validate" ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <CheckCircle2Icon data-icon="inline-start" />
            )}
            {t("validateOnly")}
          </Button>
          <Button disabled={disabled} onClick={() => void raw.save()}>
            {pending === "save" ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <SaveIcon data-icon="inline-start" />
            )}
            {t(pending === "save" ? "saving" : "saveFullConfig")}
          </Button>
        </CardFooter>
      </Card>
      <ConfigReference />
    </div>
  );
}
