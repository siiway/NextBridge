import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useAppData } from "@/context/app-data-context";
import { useI18n } from "@/context/i18n-context";
import { api, ApiError } from "@/lib/api";
import { getNestedValue, setNestedValue } from "./global-config";
import { hotPatch, readHot, type HotValues } from "./hot-config";

const configErrorMessages: Record<string, string> = {
  config_permission_denied: "configDenied",
  config_io_error: "configReadWriteError",
  config_encoding_error: "configEncodingError",
  config_not_found: "configMissing",
  config_parse_error: "configFormatError",
};

const rulesErrorMessages: Record<string, string> = {
  config_permission_denied: "configDenied",
  config_io_error: "rulesReadWriteError",
  rules_encoding_error: "rulesEncodingError",
  rules_not_found: "rulesMissing",
  rules_parse_error: "rulesParseError",
  invalid_rules: "rulesInvalid",
};

interface HotDraft {
  values: HotValues;
  original: HotValues;
  sha: string | null;
}

interface GlobalDraft {
  values: Record<string, unknown>;
  original: Record<string, unknown>;
  sha: string | null;
}

interface RawFile {
  content: string;
  format: string;
  path: string;
  sha256: string | null;
}

interface RawFeedback {
  kind: "success" | "warning" | "destructive";
  message: string;
  restartKeys?: string[];
}

function readGlobal(config: Record<string, unknown>): Record<string, unknown> {
  const global = config.global;
  return global && typeof global === "object" && !Array.isArray(global)
    ? structuredClone(global as Record<string, unknown>)
    : {};
}

function errorMessage(
  err: unknown,
  messages: Record<string, string>,
  t: (key: string) => string,
) {
  const key = err instanceof ApiError ? messages[err.code] : undefined;
  const message = key ? t(key) : err instanceof Error ? err.message : t("actionFailed");
  return err instanceof ApiError && err.details
    ? `${message}: ${JSON.stringify(err.details)}`
    : message;
}

export function useConfiguration() {
  const { data, refreshAll } = useAppData();
  const { t } = useI18n();
  const [pending, setPending] = useState<
    | "hot"
    | "global"
    | "read"
    | "validate"
    | "save"
    | "rulesRead"
    | "rulesValidate"
    | "rulesSave"
    | null
  >(null);
  const [hotDraft, setHotDraft] = useState<HotDraft | null>(null);
  const [globalDraft, setGlobalDraft] = useState<GlobalDraft | null>(null);
  const [file, setFile] = useState<RawFile | null>(null);
  const [content, setContent] = useState("");
  const [feedback, setFeedback] = useState<RawFeedback | null>(null);
  const [rulesFile, setRulesFile] = useState<RawFile | null>(null);
  const [rulesContent, setRulesContent] = useState("");
  const [rulesFeedback, setRulesFeedback] = useState<RawFeedback | null>(null);

  const originalHot = readHot(data.config);
  const hot = hotDraft ?? { values: originalHot, original: originalHot, sha: data.configSha };
  const originalGlobal = readGlobal(data.config);
  const global = globalDraft ?? {
    values: originalGlobal,
    original: originalGlobal,
    sha: data.configSha,
  };
  const rawDirty = file !== null && content !== file.content;
  const rulesDirty = rulesFile !== null && rulesContent !== rulesFile.content;
  const dirty = Boolean(hotDraft) || Boolean(globalDraft) || rawDirty || rulesDirty;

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
    setHotDraft((previous) => {
      const base = previous ?? hot;
      const values = { ...base.values, [key]: value };
      if (Object.keys(values).every((name) => base.original[name] === values[name])) return null;
      return { ...base, values };
    });
  }

  async function saveHot() {
    if (pending) return false;
    setPending("hot");
    try {
      await api.patchConfig(hotPatch(hot.original, hot.values), { expectedSha: hot.sha });
      // Never rebase a full-file edit on a revision it was not written against.
      if (!rawDirty) {
        setFile(null);
        setContent("");
      }
      setFeedback(null);
      toast.success(t("hotConfigSaved"));
      await refreshAll();
      setHotDraft(null);
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("actionFailed"));
      return false;
    } finally {
      setPending(null);
    }
  }

  function editGlobal(path: string, value: unknown) {
    setGlobalDraft((previous) => {
      const base = previous ?? global;
      const values = structuredClone(base.values);
      setNestedValue(values, path, value);
      const unchanged = JSON.stringify(values) === JSON.stringify(base.original);
      return unchanged ? null : { ...base, values };
    });
  }

  async function saveGlobal() {
    if (pending) return false;
    setPending("global");
    try {
      const result = await api.putGlobalConfig(global.values, { expectedSha: global.sha });
      if (!rawDirty) {
        setFile(null);
        setContent("");
      }
      setFeedback(null);
      toast.success(t("globalConfigSaved"));
      if (result.restart_required) {
        setFeedback({
          kind: "warning",
          message: t("globalConfigSaved"),
          restartKeys: result.restart_keys,
        });
      }
      await refreshAll();
      setGlobalDraft(null);
      return true;
    } catch (err) {
      toast.error(errorMessage(err, configErrorMessages, t));
      return false;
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
      setFeedback({ kind: "destructive", message: errorMessage(err, configErrorMessages, t) });
    } finally {
      setPending(null);
    }
  }

  async function saveRaw(): Promise<boolean> {
    if (pending || !file?.sha256) return false;
    setPending("save");
    setFeedback(null);
    try {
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
      return true;
    } catch (err) {
      setFeedback({ kind: "destructive", message: errorMessage(err, configErrorMessages, t) });
      return false;
    } finally {
      setPending(null);
    }
  }

  async function runRulesRaw(action: "read" | "validate" | "save") {
    if (pending || (action !== "read" && !rulesFile?.sha256)) return;
    setPending(action === "read" ? "rulesRead" : action === "validate" ? "rulesValidate" : "rulesSave");
    setRulesFeedback(null);
    try {
      if (action === "read") {
        const next = await api.getRawRules();
        if (!next.sha256) throw new Error(t("actionFailed"));
        setRulesFile(next);
        setRulesContent(next.content);
      } else if (action === "validate") {
        await api.validateRawRules(rulesContent);
        setRulesFeedback({ kind: "success", message: t("rulesValidOk") });
      } else if (rulesFile) {
        const result = await api.putRawRules(rulesContent, {
          expectedSha: rulesFile.sha256,
        });
        setRulesFile({ ...rulesFile, content: rulesContent, sha256: result.sha256 });
        setRulesFeedback({ kind: "success", message: t("rulesSavedOk") });
        toast.success(t("rulesSavedOk"));
        await refreshAll();
      }
    } catch (err) {
      setRulesFeedback({ kind: "destructive", message: errorMessage(err, rulesErrorMessages, t) });
    } finally {
      setPending(null);
    }
  }

  async function saveRulesRaw(): Promise<boolean> {
    if (pending || !rulesFile?.sha256) return false;
    setPending("rulesSave");
    setRulesFeedback(null);
    try {
      const result = await api.putRawRules(rulesContent, {
        expectedSha: rulesFile.sha256,
      });
      setRulesFile({ ...rulesFile, content: rulesContent, sha256: result.sha256 });
      setRulesFeedback({ kind: "success", message: t("rulesSavedOk") });
      toast.success(t("rulesSavedOk"));
      await refreshAll();
      return true;
    } catch (err) {
      setRulesFeedback({ kind: "destructive", message: errorMessage(err, rulesErrorMessages, t) });
      return false;
    } finally {
      setPending(null);
    }
  }

  return {
    pending,
    dirty,
    hot: {
      values: hot.values,
      dirty: Boolean(hotDraft),
      saving: pending === "hot",
      edit: editHot,
      save: saveHot,
      reset: () => setHotDraft(null),
    },
    global: {
      values: global.values,
      dirty: Boolean(globalDraft),
      saving: pending === "global",
      edit: editGlobal,
      save: saveGlobal,
      reset: () => setGlobalDraft(null),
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
      save: saveRaw,
      reset: () => {
        if (file) setContent(file.content);
        setFeedback(null);
      },
    },
    rulesRaw: {
      file: rulesFile,
      content: rulesContent,
      feedback: rulesFeedback,
      pending,
      dirty: rulesDirty,
      edit: (next: string) => {
        setRulesContent(next);
        setRulesFeedback(null);
      },
      load: () => runRulesRaw("read"),
      validate: () => runRulesRaw("validate"),
      save: saveRulesRaw,
      reset: () => {
        if (rulesFile) setRulesContent(rulesFile.content);
        setRulesFeedback(null);
      },
    },
  };
}

export type Configuration = ReturnType<typeof useConfiguration>;

export function readGlobalValue(values: Record<string, unknown>, path: string): unknown {
  return getNestedValue(values, path);
}
