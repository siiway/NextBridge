import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useAppData } from "@/context/app-data-context";
import { useI18n } from "@/context/i18n-context";
import { api, ApiError } from "@/lib/api";

const configErrorMessages: Record<string, string> = {
  config_permission_denied: "configDenied",
  config_io_error: "configReadWriteError",
  config_encoding_error: "configEncodingError",
  config_not_found: "configMissing",
  config_parse_error: "configFormatError",
};

interface HotDraft {
  values: Record<string, string | boolean>;
  sha: string | null;
}

interface RawFeedback {
  kind: "success" | "warning" | "destructive";
  message: string;
  restartKeys?: string[];
}

function readHot(config: Record<string, unknown>): HotDraft["values"] {
  const global = (config.global ?? {}) as Record<string, unknown>;
  return {
    command_prefix: String(global.command_prefix ?? "nb"),
    send_timeout: String(global.send_timeout ?? 2),
    strict_echo_match: Boolean(global.strict_echo_match),
    fuzzy_mention_match: Boolean(global.fuzzy_mention_match),
    mention_notify_control: global.mention_notify_control !== false,
    sanitize_nickname: global.sanitize_nickname !== false,
  };
}

export function useConfiguration() {
  const { data, refreshAll } = useAppData();
  const { t } = useI18n();
  const [pending, setPending] = useState<"hot" | "read" | "validate" | "save" | null>(null);
  const [draft, setDraft] = useState<HotDraft | null>(null);
  const [file, setFile] = useState<Awaited<ReturnType<typeof api.getRawConfig>> | null>(null);
  const [content, setContent] = useState("");
  const [feedback, setFeedback] = useState<RawFeedback | null>(null);
  const hot = draft ?? { values: readHot(data.config), sha: data.configSha };
  const rawDirty = file !== null && content !== file.content;
  const dirty = Boolean(draft) || rawDirty;

  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function editHot(key: string, value: string | boolean) {
    // Keep the original revision with the draft, not the latest background refresh.
    setDraft((previous) => {
      const base = previous ?? hot;
      const values = { ...base.values, [key]: value };
      const current = readHot(data.config);
      if (Object.keys(current).every((name) => current[name] === values[name])) return null;
      return { ...base, values };
    });
  }

  async function saveHot() {
    if (pending) return;
    setPending("hot");
    try {
      await api.patchConfig(
        {
          ...hot.values,
          command_prefix: String(hot.values.command_prefix).trim() || "nb",
          send_timeout: Number(hot.values.send_timeout) || 2,
        },
        { expectedSha: hot.sha },
      );
      // Never rebase a full-file edit on a revision it was not written against.
      if (!rawDirty) {
        setFile(null);
        setContent("");
      }
      setFeedback(null);
      toast.success(t("hotConfigSaved"));
      await refreshAll();
      setDraft(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("actionFailed"));
    } finally {
      setPending(null);
    }
  }

  async function runRaw(action: "read" | "validate" | "save") {
    if (pending || (action !== "read" && !file?.sha256)) return;
    setPending(action);
    setFeedback(null);
    try {
      if (action === "read") {
        const next = await api.getRawConfig();
        if (!next.sha256) throw new Error(t("actionFailed"));
        setFile(next);
        setContent(next.content);
      } else if (action === "validate") {
        const result = await api.validateRawConfig(content);
        setFeedback({
          kind: result.restart_keys.length ? "warning" : "success",
          message: t("configValidOk"),
          restartKeys: result.restart_keys,
        });
      } else if (file) {
        const result = await api.putRawConfig(content, {
          expectedSha: file.sha256,
          applyReload: true,
        });
        setFile({ ...file, content, sha256: result.sha256 });
        setFeedback({
          kind: result.restart_required ? "warning" : "success",
          message: t("configSavedOk"),
          restartKeys: result.restart_keys,
        });
        toast.success(t("configSavedOk"));
        await refreshAll();
      }
    } catch (err) {
      const key = err instanceof ApiError ? configErrorMessages[err.code] : undefined;
      const message = key ? t(key) : err instanceof Error ? err.message : t("actionFailed");
      setFeedback({
        kind: "destructive",
        message:
          err instanceof ApiError && err.details
            ? `${message}: ${JSON.stringify(err.details)}`
            : message,
      });
    } finally {
      setPending(null);
    }
  }

  return {
    pending,
    hot: {
      values: hot.values,
      dirty: Boolean(draft),
      saving: pending === "hot",
      edit: editHot,
      save: saveHot,
      reset: () => setDraft(null),
    },
    raw: {
      file,
      content,
      feedback,
      pending,
      dirty: rawDirty,
      edit: (next: string) => {
        setContent(next);
        setFeedback(null);
      },
      load: () => runRaw("read"),
      validate: () => runRaw("validate"),
      save: () => runRaw("save"),
    },
  };
}

export type Configuration = ReturnType<typeof useConfiguration>;
