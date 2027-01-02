import { dump as yamlDump, load as yamlLoad, YAMLException } from "js-yaml";
import { parse as tomlParse, stringify as tomlStringify, TomlError } from "smol-toml";

export type ConfigFormat = "json" | "yaml" | "toml";

export interface ConfigParseError {
  ok: false;
  message: string;
  line?: number;
  column?: number;
}

export interface ConfigParseSuccess<T = Record<string, unknown>> {
  ok: true;
  value: T;
}

export function normalizeConfigFormat(
  raw?: string | null,
  path?: string | null,
): ConfigFormat {
  const cleanRaw = (raw ?? "").trim().toLowerCase();
  if (cleanRaw === "yaml" || cleanRaw === "yml") return "yaml";
  if (cleanRaw === "toml") return "toml";
  if (cleanRaw === "json") return "json";

  const cleanPath = (path ?? "").trim().toLowerCase();
  if (cleanPath.endsWith(".yaml") || cleanPath.endsWith(".yml")) return "yaml";
  if (cleanPath.endsWith(".toml")) return "toml";
  return "json";
}

function stripNullishForToml(value: unknown): unknown {
  if (value === null || value === undefined) return undefined;
  if (Array.isArray(value)) {
    return value
      .map((item) => stripNullishForToml(item))
      .filter((item) => item !== undefined);
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const cleaned = stripNullishForToml(v);
      if (cleaned !== undefined) {
        out[k] = cleaned;
      }
    }
    return out;
  }
  return value;
}

export function stringifyConfig(data: unknown, format: ConfigFormat): string {
  const safe = data ?? {};
  if (format === "yaml") {
    return yamlDump(safe, {
      indent: 2,
      lineWidth: -1,
      noRefs: true,
    });
  }
  if (format === "toml") {
    const cleaned = stripNullishForToml(safe);
    if (!cleaned || typeof cleaned !== "object" || Array.isArray(cleaned)) {
      return "";
    }
    if (Object.keys(cleaned as Record<string, unknown>).length === 0) {
      return "";
    }
    return tomlStringify(cleaned as Record<string, unknown>);
  }
  return JSON.stringify(safe, null, 2);
}

function extractJsonPosition(
  message: string,
  text: string,
): { line?: number; column?: number } {
  const lcMatch = message.match(/line\s+(\d+)\s+column\s+(\d+)/i);
  if (lcMatch) {
    return {
      line: Number(lcMatch[1]),
      column: Number(lcMatch[2]),
    };
  }
  const posMatch = message.match(/position\s+(\d+)/i);
  if (posMatch) {
    const pos = Math.min(Number(posMatch[1]), text.length);
    const slice = text.slice(0, pos);
    const lines = slice.split("\n");
    return {
      line: lines.length,
      column: (lines[lines.length - 1]?.length ?? 0) + 1,
    };
  }
  return {};
}

export function parseConfig(
  text: string,
  format: ConfigFormat,
  opts?: { allowAnyRoot?: boolean },
): ConfigParseSuccess<unknown> | ConfigParseError {
  const allowAnyRoot = opts?.allowAnyRoot ?? false;
  try {
    let parsed: unknown;
    if (format === "yaml") {
      try {
        parsed = yamlLoad(text);
      } catch (err) {
        const commentOnly =
          text
            .split("\n")
            .every((line) => {
              const trimmed = line.trim();
              return trimmed === "" || trimmed.startsWith("#");
            });
        if (!commentOnly) throw err;
        parsed = {};
      }
      if (parsed === undefined || parsed === null) {
        parsed = {};
      }
    } else if (format === "toml") {
      parsed = text.trim() === "" ? {} : tomlParse(text);
    } else {
      parsed = JSON.parse(text);
    }

    if (
      !allowAnyRoot &&
      (parsed === null || typeof parsed !== "object" || Array.isArray(parsed))
    ) {
      return {
        ok: false,
        message: "Root value must be an object / mapping",
        line: 1,
        column: 1,
      };
    }

    return { ok: true, value: parsed };
  } catch (err) {
    if (err instanceof YAMLException) {
      return {
        ok: false,
        message: err.reason || err.message,
        line: typeof err.mark?.line === "number" ? err.mark.line + 1 : undefined,
        column:
          typeof err.mark?.column === "number" ? err.mark.column + 1 : undefined,
      };
    }
    if (err instanceof TomlError) {
      return {
        ok: false,
        message: err.message.split("\n")[0] || err.message,
        line: typeof err.line === "number" ? err.line : undefined,
        column: typeof err.column === "number" ? err.column : undefined,
      };
    }
    const message = err instanceof Error ? err.message : String(err);
    const pos = format === "json" ? extractJsonPosition(message, text) : {};
    return {
      ok: false,
      message,
      ...pos,
    };
  }
}

export function lineColToOffset(
  docText: string,
  line?: number,
  column?: number,
): { from: number; to: number } {
  if (!docText.length) return { from: 0, to: 0 };
  const lines = docText.split("\n");
  const targetLine = Math.max(1, Math.min(line ?? 1, lines.length));
  let offset = 0;
  for (let i = 0; i < targetLine - 1; i++) {
    offset += lines[i].length + 1;
  }
  const lineText = lines[targetLine - 1] ?? "";
  const colIdx = Math.max(0, Math.min((column ?? 1) - 1, lineText.length));
  const from = Math.min(offset + colIdx, docText.length);
  const lineEnd = offset + lineText.length;
  const to = Math.max(from, Math.min(Math.max(from + 1, lineEnd), docText.length));
  return { from, to };
}
