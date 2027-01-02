import {
  AlertCircleIcon,
  AlertTriangleIcon,
  CheckCircle2Icon,
  RefreshCwIcon,
  SaveIcon,
  ShieldAlertIcon,
} from "lucide-react";
import { CodeEditor } from "@/components/code-editor";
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
import type { Configuration } from "./useConfiguration";

function FileFeedback({ feedback }: Pick<Configuration["rulesRaw"], "feedback">) {
  const { t } = useI18n();
  if (!feedback) return null;
  const Icon =
    feedback.kind === "destructive"
      ? AlertCircleIcon
      : feedback.kind === "warning"
        ? AlertTriangleIcon
        : CheckCircle2Icon;
  return (
    <Alert variant={feedback.kind} className="[overflow-wrap:anywhere]">
      <Icon />
      <AlertTitle className="whitespace-pre-wrap">{feedback.message}</AlertTitle>
      {feedback.kind === "warning" && feedback.restartKeys?.length ? (
        <AlertDescription>
          <p>
            {t("restartBannerKeys")} <code>{feedback.restartKeys.join(", ")}</code>
          </p>
        </AlertDescription>
      ) : null}
    </Alert>
  );
}

export function RawRulesSettings({ rules }: { rules: Configuration["rulesRaw"] }) {
  const { t, lang } = useI18n();
  const { pending, file } = rules;
  const disabled = Boolean(pending) || !file?.sha256;
  const heightKey = file?.path ?? "rules";
  const button = (
    <Button
      variant="outline"
      size="sm"
      disabled={Boolean(pending)}
      onClick={rules.dirty ? undefined : rules.load}
    >
      <RefreshCwIcon data-icon="inline-start" />
      {t("refresh")}
    </Button>
  );
  return (
    <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(19rem,30%)]">
      <Card className="min-w-0" aria-busy={Boolean(pending)}>
        <CardHeader className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>{t("rawRulesTitle")}</CardTitle>
            {rules.dirty && <Badge variant="warning">{lang === "zh" ? "未保存" : "Unsaved"}</Badge>}
            <div className="ml-auto">
              {rules.dirty ? (
                <AlertDialog>
                  <AlertDialogTrigger asChild>{button}</AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>{t("reloadLatest")}</AlertDialogTitle>
                      <AlertDialogDescription>{t("rulesReloadDiscard")}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
                      <AlertDialogAction variant="destructive" onClick={rules.load}>
                        {t("reloadLatest")}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              ) : (
                button
              )}
            </div>
          </div>
          {file && (
            <CardDescription className="break-all font-mono text-xs">{file.path}</CardDescription>
          )}
        </CardHeader>
        <CardContent className="flex min-w-0 flex-col gap-3">
          <Alert variant="warning" role="note">
            <ShieldAlertIcon />
            <AlertDescription>{t("rawRulesDesc")}</AlertDescription>
          </Alert>
          {file ? (
            <CodeEditor
              key={heightKey}
              value={rules.content}
              onChange={rules.edit}
              readOnly={Boolean(pending)}
              language={normalizeConfigFormat(file.format, file.path)}
              ariaLabel={t("rawRulesTitle")}
              resizable
              defaultHeight="min(50dvh, 520px)"
              minHeight="min(32dvh, 320px)"
              maxHeight="min(58dvh, 680px)"
            />
          ) : (
            pending === "rulesRead" && (
              <div role="status" className="flex min-h-36 items-center justify-center gap-2">
                <Spinner />
                {t("loading")}
              </div>
            )
          )}
          <FileFeedback feedback={rules.feedback} />
        </CardContent>
        <CardFooter className="flex-wrap gap-2">
          <Button variant="outline" disabled={disabled} onClick={rules.validate}>
            {pending === "rulesValidate" ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <CheckCircle2Icon data-icon="inline-start" />
            )}
            {t("validateRules")}
          </Button>
          <Button disabled={disabled} onClick={() => void rules.save()}>
            {pending === "rulesSave" ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <SaveIcon data-icon="inline-start" />
            )}
            {t(pending === "rulesSave" ? "saving" : "saveRules")}
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
