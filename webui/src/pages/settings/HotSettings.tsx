import { SaveIcon } from "lucide-react";
import { ConfigHelpPopover, DocsLinkButton } from "@/components/config-help";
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
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { useI18n } from "@/context/i18n-context";
import { HOT_CONFIG_DOCS, type HotConfigDoc } from "@/lib/docs-catalog";
import type { Configuration } from "./useConfiguration";

function HotField({ doc, hot, slug }: { doc: HotConfigDoc; hot: Configuration["hot"]; slug: string }) {
  const { lang } = useI18n();
  const id = `hot-${doc.key}`;
  const label = (
    <div className="flex flex-wrap items-center gap-1">
      <FieldLabel htmlFor={id}>{doc.label[lang]}</FieldLabel>
      <ConfigHelpPopover
        title={doc.key}
        description={doc.detail[lang]}
        defaultValue={doc.defaultValue}
        docSlug={slug}
      />
    </div>
  );
  const description = <FieldDescription id={`${id}-hint`}>{doc.short[lang]}</FieldDescription>;
  if (doc.type === "boolean")
    return (
      <Field orientation="horizontal" className="justify-between rounded-lg border p-3">
        <FieldContent className="min-w-0 gap-1">
          {label}
          {description}
          <code className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{doc.key}</code>
        </FieldContent>
        <Switch
          id={id}
          aria-describedby={`${id}-hint`}
          disabled={hot.saving}
          checked={Boolean(hot.values[doc.key])}
          onCheckedChange={(checked) => hot.edit(doc.key, checked)}
        />
      </Field>
    );
  return (
    <Field>
      {label}
      <Input
        id={id}
        aria-describedby={`${id}-hint`}
        disabled={hot.saving}
        type={doc.type}
        step={doc.type === "number" ? "0.5" : undefined}
        placeholder={doc.defaultValue}
        value={String(hot.values[doc.key])}
        onChange={(event) => hot.edit(doc.key, event.target.value)}
      />
      {description}
    </Field>
  );
}

export function HotSettings({ hot }: { hot: Configuration["hot"] }) {
  const { lang, t } = useI18n();
  const slug = lang === "zh" ? "configuration#热重载" : "configuration#hot-reload";
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void hot.save();
      }}
    >
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <div className="flex flex-col gap-1">
            <CardTitle>{t("hotConfigTitle")}</CardTitle>
            <CardDescription>{t("hotConfigDesc")}</CardDescription>
          </div>
          <DocsLinkButton slug={slug} size="sm" />
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              {HOT_CONFIG_DOCS.filter((doc) => doc.type !== "boolean").map((doc) => (
                <HotField key={doc.key} doc={doc} hot={hot} slug={slug} />
              ))}
            </div>
            <div className="grid gap-3 xl:grid-cols-2">
              {HOT_CONFIG_DOCS.filter((doc) => doc.type === "boolean").map((doc) => (
                <HotField key={doc.key} doc={doc} hot={hot} slug={slug} />
              ))}
            </div>
          </FieldGroup>
        </CardContent>
        <CardFooter className="flex-wrap gap-2">
          <Button type="submit" disabled={hot.saving}>
            {hot.saving ? <Spinner data-icon="inline-start" /> : <SaveIcon data-icon="inline-start" />}
            {t(hot.saving ? "saving" : "saveHotConfig")}
          </Button>
          {hot.dirty && (
            <>
              <Button type="button" variant="outline" disabled={hot.saving} onClick={hot.reset}>
                {t("cancel")}
              </Button>
              <Badge variant="warning" className="sm:ml-auto">
                {lang === "zh" ? "未保存" : "Unsaved"}
              </Badge>
            </>
          )}
        </CardFooter>
      </Card>
    </form>
  );
}
