import type { WallpaperPayload, WallpaperSnapshot } from "@/types";
import { pageLoading } from "./page-loading";
import type {
  AuditEntry,
  BindingGroup,
  DriverStatus,
  LogEntry,
  PlatformInfo,
  PluginStatus,
  RuleObject,
  SimulationResult,
  SummaryData,
} from "./types";

type BindingAccount = Pick<BindingGroup["members"][number], "instance_id" | "platform_user_id">;

function resolveApiBase(): string {
  const path = window.location.pathname;
  const idx = path.indexOf("/_nextbridge/ui");
  if (idx >= 0) {
    return `${path.slice(0, idx)}/_nextbridge`;
  }
  return "/_nextbridge";
}

export const API_BASE = resolveApiBase();

export class ApiError extends Error {
  public status: number;
  public code: string;
  public details: unknown;

  constructor(status: number, code: string, message: string, details: unknown = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let onUnauthorized: (() => void) | null = null;
export function setUnauthorizedHandler(fn: (() => void) | null): void {
  onUnauthorized = fn;
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  { skipAuthHook = false }: { skipAuthHook?: boolean } = {},
): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set("X-Requested-With", "NextBridge-WebUI");
  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: "same-origin",
  });

  // Background SSE refreshes must not flash the navigation indicator.
  const res = await (options.method || skipAuthHook ? pageLoading.track(response) : response);

  if (res.status === 401 && !skipAuthHook && onUnauthorized) {
    onUnauthorized();
  }

  const ct = res.headers.get("content-type") || "";
  if (!ct.includes("application/json")) {
    const text = await res.text();
    if (!res.ok) {
      throw new ApiError(res.status, "http_error", text || res.statusText);
    }
    return text as unknown as T;
  }

  const payload = await res.json();
  if (!res.ok || payload?.ok === false) {
    const err = payload?.error ?? {};
    throw new ApiError(
      res.status,
      err.code || "request_failed",
      err.message || res.statusText || "Request failed",
      err.details ?? null,
    );
  }

  return payload.data as T;
}

function buildIfMatch(opts?: { expectedSha?: string | null; force?: boolean }) {
  const qs = opts?.force ? "?force=true" : "";
  const headers: Record<string, string> = {};
  if (opts?.expectedSha && !opts?.force) {
    headers["If-Match"] = `"${opts.expectedSha}"`;
  }
  return { qs, headers };
}

export const api = {
  getWallpapers: (admin: boolean) =>
    request<WallpaperSnapshot>(admin ? "/admin/wallpapers" : "/wallpapers"),

  saveWallpapers: (config: WallpaperPayload | null, revision: string) =>
    request<WallpaperSnapshot>("/admin/wallpapers", {
      method: config ? "PUT" : "DELETE",
      headers: { "If-Match": `"${revision}"` },
      body: config ? JSON.stringify(config) : undefined,
    }),

  checkAuth: () =>
    request<{ authenticated: boolean; user: string | null; method: string | null }>(
      "/auth/me",
      {},
      { skipAuthHook: true },
    ),

  login: (username: string, password: string) =>
    request<{ user: string; expires_in: number }>(
      "/auth/login",
      { method: "POST", body: JSON.stringify({ username, password }) },
      { skipAuthHook: true },
    ),

  logout: () =>
    request<{ logged_out: boolean }>(
      "/auth/logout",
      { method: "POST" },
      { skipAuthHook: true },
    ),

  getSummary: () => request<SummaryData>("/summary"),
  getDrivers: () => request<{ drivers: Record<string, DriverStatus> }>("/drivers"),
  getPlugins: () => request<{ plugins: Record<string, PluginStatus> }>("/plugins"),
  getPlatforms: () => request<{ platforms: PlatformInfo[] }>("/platforms"),

  getRules: () =>
    request<{
      rules: RuleObject[];
      path: string | null;
      format?: string | null;
      sha256: string | null;
    }>("/rules"),

  createRule: (
    rule: RuleObject,
    opts?: { expectedSha?: string | null; force?: boolean },
  ) => {
    const { qs, headers } = buildIfMatch(opts);
    return request<{ rules: number; backup: string | null; sha256: string | null }>(
      `/admin/rules${qs}`,
      { method: "POST", headers, body: JSON.stringify(rule) },
    );
  },

  updateRule: (
    ruleId: string,
    rule: RuleObject,
    opts?: { expectedSha?: string | null; force?: boolean },
  ) => {
    const { qs, headers } = buildIfMatch(opts);
    return request<{ rules: number; backup: string | null; sha256: string | null }>(
      `/admin/rules/${encodeURIComponent(ruleId)}${qs}`,
      { method: "PUT", headers, body: JSON.stringify(rule) },
    );
  },

  deleteRule: (
    ruleId: string,
    opts?: { expectedSha?: string | null; force?: boolean },
  ) => {
    const { qs, headers } = buildIfMatch(opts);
    return request<{ rules: number; backup: string | null; sha256: string | null }>(
      `/admin/rules/${encodeURIComponent(ruleId)}${qs}`,
      { method: "DELETE", headers },
    );
  },

  testRules: (payload: {
    instance_id: string;
    platform?: string;
    channel: Record<string, unknown>;
    user: string;
    user_id: string;
    text: string;
  }) =>
    request<SimulationResult>("/admin/rules/test", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getConfig: () =>
    request<{
      config: Record<string, unknown>;
      path: string | null;
      format?: string | null;
      sha256: string | null;
    }>("/config"),

  patchConfig: (
    patch: Record<string, unknown>,
    opts?: { expectedSha?: string | null; force?: boolean },
  ) => {
    const { qs, headers } = buildIfMatch(opts);
    return request<{ updated: string[]; backup: string | null; sha256: string | null }>(
      `/admin/config${qs}`,
      { method: "PATCH", headers, body: JSON.stringify(patch) },
    );
  },

  putGlobalConfig: (
    global: Record<string, unknown>,
    opts?: { expectedSha?: string | null; force?: boolean },
  ) => {
    const { qs, headers } = buildIfMatch(opts);
    return request<{
      updated: string[];
      backup: string | null;
      sha256: string | null;
      restart_required: boolean;
      restart_keys: string[];
    }>(`/admin/config/global${qs}`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ global }),
    });
  },

  getRawConfig: () =>
    request<{ content: string; format: string; path: string; sha256: string | null }>(
      "/admin/config/raw",
    ),

  getRawRules: () =>
    request<{ content: string; format: string; path: string; sha256: string | null }>(
      "/admin/rules/raw",
    ),

  validateRawRules: (content: string) =>
    request<{ valid: boolean; rules: number }>("/admin/rules/validate", {
      method: "POST",
      body: JSON.stringify({ content }),
    }),

  putRawRules: (
    content: string,
    opts?: { expectedSha?: string | null; force?: boolean },
  ) => {
    const { qs, headers } = buildIfMatch(opts);
    return request<{
      saved: boolean;
      rules: number;
      sha256: string | null;
      backup: string | null;
    }>(`/admin/rules/raw${qs}`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ content }),
    });
  },

  validateRawConfig: (content: string) =>
    request<{ valid: boolean; restart_keys: string[] }>("/admin/config/validate", {
      method: "POST",
      body: JSON.stringify({ content }),
    }),

  putRawConfig: (
    content: string,
    opts?: { expectedSha?: string | null; force?: boolean; applyReload?: boolean },
  ) => {
    const { qs, headers } = buildIfMatch(opts);
    return request<{
      saved: boolean;
      sha256: string | null;
      backup: string | null;
      reloaded: unknown;
      restart_required: boolean;
      restart_keys: string[];
    }>(`/admin/config/raw${qs}`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ content, apply_reload: opts?.applyReload ?? true }),
    });
  },

  restartDriver: (instanceId: string) =>
    request(`/admin/drivers/${encodeURIComponent(instanceId)}/restart`, {
      method: "POST",
    }),

  reloadDriver: (instanceId: string) =>
    request(`/admin/drivers/${encodeURIComponent(instanceId)}/reload`, {
      method: "POST",
    }),

  upsertDriver: (
    platform: string,
    instanceId: string,
    config: Record<string, unknown>,
    opts?: { expectedSha?: string | null; force?: boolean; createOnly?: boolean },
  ) => {
    const { qs, headers } = buildIfMatch(opts);
    const query = opts?.createOnly ? `${qs}${qs ? "&" : "?"}create_only=true` : qs;
    return request<{
      platform: string;
      instance_id: string;
      sha256: string | null;
      backup: string | null;
      updated_drivers: string[];
    }>(
      `/admin/drivers/${encodeURIComponent(platform)}/${encodeURIComponent(instanceId)}${query}`,
      { method: "PUT", headers, body: JSON.stringify({ config }) },
    );
  },

  deleteDriver: (platform: string, instanceId: string) =>
    request<{ platform: string; instance_id: string; sha256: string | null }>(
      `/admin/drivers/${encodeURIComponent(platform)}/${encodeURIComponent(instanceId)}`,
      { method: "DELETE" },
    ),

  pluginAction: (
    name: string,
    action: "enable" | "disable" | "restart",
    force = false,
  ) =>
    request(
      `/admin/plugins/${encodeURIComponent(name)}/${action}${force ? "?force=true" : ""}`,
      { method: "POST" },
    ),

  reloadAll: () =>
    request<{ rules: number; command_prefix: string; drivers: string[] }>(
      "/admin/reload",
      { method: "POST" },
    ),

  getLogs: (params?: { limit?: number; level?: string; source?: string }) => {
    const sp = new URLSearchParams();
    if (params?.limit) sp.set("limit", String(params.limit));
    if (params?.level) sp.set("level", params.level);
    if (params?.source) sp.set("source", params.source);
    const qs = sp.toString();
    return request<{ logs: LogEntry[] }>(`/logs${qs ? `?${qs}` : ""}`);
  },

  getAudit: (limit = 100) =>
    request<{ entries: AuditEntry[] }>(`/audit?limit=${limit}`),

  getBindings: (q = "") => {
    const qs = q ? `?q=${encodeURIComponent(q)}` : "";
    return request<{ bindings: BindingGroup[]; total: number }>(`/bindings${qs}`);
  },

  addBinding: (source: BindingAccount, target: BindingAccount) =>
    request<{ global_user_id: string }>("/admin/bindings", { method: "POST", body: JSON.stringify({ source, target }) }),

  deleteBinding: (instanceId: string, platformUserId: string) =>
    request(
      `/admin/bindings/${encodeURIComponent(instanceId)}/${encodeURIComponent(platformUserId)}`,
      { method: "DELETE" },
    ),
};
