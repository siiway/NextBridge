import { BookOpenIcon, GlobeIcon } from "lucide-react";
import { PlatformIcon } from "@/components/platform-icon";
import { SmartCombobox } from "@/components/smart-combobox";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/context/i18n-context";
import { getPlatformDoc } from "@/lib/docs-catalog";
import type { PlatformInfo } from "@/lib/types";

interface IdentityProps {
  isNew: boolean;
  platform: string;
  instanceId: string;
  platforms: PlatformInfo[];
  invalid: boolean;
  onPlatformChange: (next: string) => void;
  onInstanceChange: (next: string) => void;
}

export function DriverIdentity({
  isNew,
  platform,
  instanceId,
  platforms,
  invalid,
  onPlatformChange,
  onInstanceChange,
}: IdentityProps) {
  const { lang, t } = useI18n();
  const options = platforms.map((info) => {
    const transport = getPlatformDoc(info.platform)?.transport;
    return {
      value: info.platform,
      label: lang === "zh" ? info.name_zh : info.name_en,
      description: transport?.[lang] ?? info.platform,
      badge: info.platform,
      icon: <PlatformIcon platform={info.platform} className="size-4" />,
      keywords: [info.name_zh, info.name_en, transport?.zh, transport?.en].join(" "),
    };
  });
  return (
    <FieldGroup className="grid gap-4 sm:grid-cols-2">
      <Field data-disabled={!isNew} className="min-w-0">
        <FieldLabel htmlFor="nb-drv-platform">{t("platformLabel")}</FieldLabel>
        <SmartCombobox
          id="nb-drv-platform"
          options={options}
          value={platform}
          disabled={!isNew}
          placeholder={t("pickPlatform")}
          emptyText={t("commandEmpty")}
          onValueChange={onPlatformChange}
        />
      </Field>
      <Field data-disabled={!isNew} data-invalid={invalid} className="min-w-0">
        <FieldLabel htmlFor="nb-drv-inst-id">{t("instanceLabel")}</FieldLabel>
        <Input
          id="nb-drv-inst-id"
          placeholder="e.g. qq_main"
          aria-invalid={invalid}
          required
          autoCapitalize="none"
          spellCheck={false}
          value={instanceId}
          disabled={!isNew}
          aria-describedby="instance-hint"
          onChange={(event) => onInstanceChange(event.target.value)}
        />
        {invalid && <FieldError>{t("instanceIdRequired")}</FieldError>}
        <FieldDescription id="instance-hint">{t("instanceIdHint")}</FieldDescription>
      </Field>
    </FieldGroup>
  );
}

export function PlatformGuide({
  platform,
  expanded,
  needsHttp,
}: {
  platform: string;
  expanded: boolean;
  needsHttp: boolean;
}) {
  const { lang, t } = useI18n();
  const doc = getPlatformDoc(platform);
  if (!doc) return null;
  return (
    <Accordion
      type="single"
      collapsible
      defaultValue={expanded ? "guide" : undefined}
      className="rounded-lg border px-3"
    >
      <AccordionItem value="guide">
        <AccordionTrigger>
          <span className="flex flex-wrap items-center gap-2">
            <BookOpenIcon className="size-4" />
            {t("platformGuideTitle")}
            <Badge variant="outline" className="max-w-full">
              <span className="truncate">{doc.transport[lang]}</span>
            </Badge>
            {needsHttp && (
              <Badge variant="info">
                <GlobeIcon data-icon="inline-start" />
                {t("needsHttpBadge")}
              </Badge>
            )}
          </span>
        </AccordionTrigger>
        <AccordionContent>
          <p>{doc.summary[lang]}</p>
          <ul className="flex list-disc flex-col gap-1 pl-4 text-muted-foreground">
            {doc.setupTips[lang].map((tip) => (
              <li key={tip}>{tip}</li>
            ))}
          </ul>
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}
