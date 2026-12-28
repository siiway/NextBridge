import type { ComponentProps } from "react";
import { PencilIcon } from "lucide-react";
import { DetailSections } from "@/components/common/DetailSections";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useAppData } from "@/context/app-data-context";
import { useI18n } from "@/context/i18n-context";
import type { RuleObject } from "@/lib/types";

export function RuleDetails({
  rule,
  onClose,
  onEdit,
}: {
  rule: RuleObject | null;
  onClose: () => void;
  onEdit: (rule: RuleObject) => void;
}) {
  const { t, lang } = useI18n();
  const { data } = useAppData();
  const sections: ComponentProps<typeof DetailSections>["sections"] = [];
  const connected = rule?.type === "connect";

  function addChannels(title: string, channels: RuleObject["channels"]) {
    if (!channels) return;
    const rows = Object.entries(channels).map(([id, fields]) => [
      id,
      data.drivers[id]?.platform ?? "—",
      Object.entries(fields ?? {})
        .filter(([key]) => key !== "msg")
        .map(([k, v]) => `${k}=${v}`)
        .join(", "),
      fields?.msg ? JSON.stringify(fields.msg) : "—",
    ]);
    const overrides = rows.some((row) => row[3] !== "—");
    const columns = [t("colInstance"), t("colPlatform"), t("simChannelVal")];
    if (overrides) columns.push(t("perChannelOverride"));
    sections.push({ id: title, title, kind: "table", data: { columns, rows } });
  }

  if (rule) {
    sections.push({
      id: "summary",
      title: t("colDetail"),
      kind: "kv_grid",
      data: {
        [t("ruleTypeLabel")]: t(connected ? "typeConnect" : "typeForward"),
        [t("hits")]: (data.summary?.metrics.by_rule[rule.id ?? ""] ?? 0).toLocaleString(),
      },
    });
    if (connected) addChannels(t("channelsSection"), rule.channels);
    else {
      addChannels(t("fromSection"), rule.from);
      addChannels(t("toSection"), rule.to);
    }
    const match = [
      [t("keywordsLabel"), rule.match?.keywords?.join(", ")],
      [t("usersInclude"), rule.match?.users?.include?.join(", ")],
      [t("usersExclude"), rule.match?.users?.exclude?.join(", ")],
    ].filter(([, value]) => value);
    const columns = [lang === "zh" ? "字段" : "Field", lang === "zh" ? "值" : "Value"];
    if (match.length)
      sections.push({
        id: "match",
        title: t("conditionsTitle"),
        kind: "table",
        data: { columns, rows: match },
      });
    if (rule.msg)
      sections.push({
        id: "templates",
        title: t("msgFormatLabel"),
        kind: "table",
        data: { columns, rows: Object.entries(rule.msg) },
      });
  }

  return (
    <Sheet open={!!rule} onOpenChange={(open) => !open && onClose()}>
      <SheetContent size="lg" className="gap-0">
        <SheetHeader className="shrink-0 border-b pr-12">
          <SheetTitle className="break-all">{rule?.id || "(auto)"}</SheetTitle>
          <SheetDescription>{t(connected ? "connectExplain" : "forwardExplain")}</SheetDescription>
        </SheetHeader>
        <ScrollArea className="min-h-0 flex-1 [&_[data-slot=scroll-area-viewport]>div]:!block">
          <div className="p-4 [&_td]:whitespace-normal [&_td]:[overflow-wrap:anywhere]">
            <DetailSections sections={sections} />
          </div>
        </ScrollArea>
        <SheetFooter className="shrink-0 flex-row justify-end border-t pb-[max(1rem,env(safe-area-inset-bottom))]">
          <Button variant="outline" onClick={onClose}>
            {t("close")}
          </Button>
          <Button onClick={() => rule && onEdit(rule)}>
            <PencilIcon data-icon="inline-start" />
            {t("edit")}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
