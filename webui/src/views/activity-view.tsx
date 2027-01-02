import { useCallback, useEffect, useState } from "react";
import { PauseIcon, PlayIcon, RefreshCwIcon } from "lucide-react";
import { PageHeader } from "@/components/common/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAppData } from "@/context/app-data-context";
import { useI18n } from "@/context/i18n-context";
import { api } from "@/lib/api";
import { AuditRecords } from "@/pages/activity/AuditRecords";
import { BindingRecords } from "@/pages/activity/BindingRecords";
import { LiveLogs } from "@/pages/activity/LiveLogs";

const tabs = { logs: "tabLogs", audit: "tabAudit", bindings: "tabBindings" } as const;
const connection = {
  connected: { variant: "success", label: "liveConnected" },
  reconnecting: { variant: "warning", label: "liveReconnecting" },
  offline: { variant: "outline", label: "liveOffline" },
} as const;

function LogActions({ paused, toggle }: { paused: boolean; toggle: () => void }) {
  const { t } = useI18n();
  const { streamState } = useAppData();
  const status = connection[streamState];
  const Icon = paused ? PlayIcon : PauseIcon;
  return (
    <>
      <Badge variant={status.variant}>{t(status.label)}</Badge>
      <Button variant="outline" size="sm" onClick={toggle}>
        <Icon data-icon="inline-start" />
        {t(paused ? "resumeScroll" : "pauseScroll")}
      </Button>
    </>
  );
}

async function fetchAudit() {
  return (await api.getAudit(100)).entries;
}

async function fetchBindings(query: string) {
  return (await api.getBindings(query)).bindings;
}

function useRecords<T>(active: boolean, fetchRows: (query: string) => Promise<T[]>, query = "") {
  const { t } = useI18n();
  const [rows, setRows] = useState<T[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((n) => n + 1), []);

  useEffect(() => {
    if (!active) return;
    // Ignore older responses when the search changes or another tab opens.
    let stale = false;
    setLoading(true);
    setError("");
    const timer = window.setTimeout(
      async () => {
        try {
          const next = await fetchRows(query);
          if (!stale) setRows(next);
        } catch (err) {
          if (!stale) setError(err instanceof Error ? err.message : t("actionFailed"));
        } finally {
          if (!stale) setLoading(false);
        }
      },
      query ? 250 : 0,
    );
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
  }, [active, fetchRows, query, revision, t]);

  return { rows, loading, error, refresh };
}

export function ActivityView({
  activeTab,
  onTabChange,
}: {
  activeTab?: keyof typeof tabs;
  onTabChange?: (next: keyof typeof tabs) => void;
}) {
  const { t } = useI18n();
  const [localTab, setLocalTab] = useState<keyof typeof tabs>("logs");
  const [paused, setPaused] = useState(false);
  const [query, setQuery] = useState("");
  const current = activeTab ?? localTab;
  const audit = useRecords(current === "audit", fetchAudit);
  const bindings = useRecords(current === "bindings", fetchBindings, query.trim());
  const records = current === "audit" ? audit : bindings;

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <PageHeader
        title={t("navActivity")}
        description={t("activityDesc")}
        actions={
          current === "logs" ? (
            <LogActions paused={paused} toggle={() => setPaused((value) => !value)} />
          ) : (
            <Button variant="outline" size="sm" onClick={records.refresh} disabled={records.loading}>
              {records.loading ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <RefreshCwIcon data-icon="inline-start" />
              )}
              {t("refresh")}
            </Button>
          )
        }
      />
      <Tabs
        value={current}
        className="min-w-0 gap-4"
        onValueChange={(value) => {
          if (value === "logs" || value === "audit" || value === "bindings") {
            (onTabChange ?? setLocalTab)(value);
          }
        }}
      >
        <TabsList aria-label={t("navActivity")} className="max-sm:w-full">
          {Object.entries(tabs).map(([value, label]) => (
            <TabsTrigger key={value} value={value}>
              {t(label)}
            </TabsTrigger>
          ))}
        </TabsList>
        <LiveLogs active={current === "logs"} paused={paused} />
        <AuditRecords {...audit} />
        <BindingRecords {...bindings} query={query} setQuery={setQuery} />
      </Tabs>
    </div>
  );
}
