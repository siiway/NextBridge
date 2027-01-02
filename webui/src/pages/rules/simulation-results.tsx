import * as React from "react";
import { AlertCircleIcon, ArrowRightIcon, CheckCircle2Icon, XCircleIcon } from "lucide-react";
import { PlatformIcon } from "@/components/platform-icon";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { useI18n } from "@/context/i18n-context";
import type { SimulationDelivery, SimulationResult } from "@/lib/types";
import { MessagePreview } from "./message-preview";

function Delivery({ delivery }: { delivery: SimulationDelivery }) {
  const { t } = useI18n();
  return (
    <li className="flex min-w-0 flex-col gap-2 border-l pl-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <ArrowRightIcon className="size-4 text-muted-foreground" />
        <PlatformIcon platform={delivery.target_platform} className="size-4" />
        <span className="font-medium">
          {delivery.target_instance} ({delivery.target_platform})
        </span>
        <span className="font-mono text-xs text-muted-foreground">
          {JSON.stringify(delivery.target_channel)}
        </span>
      </div>
      {delivery.blocked_sensitive ? (
        <Alert variant="destructive">
          <AlertCircleIcon />
          <AlertTitle>{t("simSensitiveWarn")}</AlertTitle>
        </Alert>
      ) : (
        <MessagePreview
          title={delivery.rich_header?.title}
          content={delivery.rich_header?.content}
          header={delivery.webhook_title ?? undefined}
          text={delivery.formatted_text}
        />
      )}
    </li>
  );
}

export function SimulationResults({ result }: { result: SimulationResult }) {
  const { lang, t } = useI18n();
  const [filter, setFilter] = React.useState("all");
  const items = result.results.filter(
    (item) => filter === "all" || item.matched === (filter === "matched"),
  );
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 role="status" className="font-medium tabular-nums">
          {lang === "zh"
            ? `共检查 ${result.total_rules} 条规则，命中 ${result.matched_rules} 条`
            : `Checked ${result.total_rules} rules, matched ${result.matched_rules}`}
        </h3>
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={filter}
          aria-label={t("colResult")}
          onValueChange={(value) => value && setFilter(value)}
        >
          <ToggleGroupItem value="all">{t("filterAll")}</ToggleGroupItem>
          <ToggleGroupItem value="matched">{t("simMatched")}</ToggleGroupItem>
          <ToggleGroupItem value="skipped">{t("simSkipped")}</ToggleGroupItem>
        </ToggleGroup>
      </div>
      {!items.length && (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{t("noRules")}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      )}
      <ol className="divide-y border-t">
        {items.map((item) => (
          <li key={item.rule_id} className="flex flex-col gap-2 py-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={item.matched ? "secondary" : "outline"}>
                {item.matched ? (
                  <CheckCircle2Icon data-icon="inline-start" className="text-status-healthy" />
                ) : (
                  <XCircleIcon data-icon="inline-start" />
                )}
                {t(item.matched ? "simMatched" : "simSkipped")}
              </Badge>
              <span className="font-medium">{item.rule_id}</span>
              <Badge className="ml-auto" variant="outline">
                {t(item.type === "connect" ? "typeConnect" : "typeForward")}
              </Badge>
            </div>
            <p className="text-sm text-muted-foreground">{t(`reason_${item.reason}`)}</p>
            {item.matched && item.deliveries.length > 0 && (
              <>
                <p className="mt-1 text-xs text-muted-foreground">{t("simDeliveries")}</p>
                <ul className="flex flex-col gap-4">
                  {item.deliveries.map((delivery, index) => (
                    <Delivery key={index} delivery={delivery} />
                  ))}
                </ul>
              </>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
