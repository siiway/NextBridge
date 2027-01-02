# Admin API

NextBridge exposes a small HTTP API for runtime inspection and management. It is served by the shared HTTP server under the `/_nextbridge` prefix.

::: warning Disabled by default
The API is only reachable when `global.plugins.admin.enable` is `true` and a password is set. Otherwise every route except `GET /_nextbridge/health` returns `404`.
:::

## Authentication

Protected endpoints accept either HTTP Basic Auth or an `HttpOnly; SameSite=Strict` signed session cookie issued by `POST /_nextbridge/auth/login` (used by the [WebUI Console](./webui)), backed by:

```yaml
global:
  plugins:
    admin:
      enable: true
      user: admin
      password: change-me
      webui: true
```

Authentication is fail-closed: if the admin API is disabled, protected routes (and `/_nextbridge/ui/`) do not exist at all. Failed attempts are recorded in the audit log, and login attempts are rate-limited per IP (8 failures within 5 minutes returns `429`).

## Response format

Every response except `GET /_nextbridge/metrics` is wrapped in a consistent envelope; the metrics endpoint returns Prometheus text format.

Success:

```json
{ "ok": true, "data": { } }
```

Error:

```json
{
  "ok": false,
  "error": {
    "code": "invalid_rules",
    "message": "human readable message",
    "details": null
  }
}
```

Common status codes: `400` validation error, `401` authentication failure, `403` config filesystem access denied, `404` unknown target, `409` optimistic-lock conflict, `503` reload engine unavailable.

## Read endpoints

| Method | Path | Description |
|---|---|---|
| `GET` | `/_nextbridge/health` | Liveness probe. Public, no auth. |
| `GET` | `/_nextbridge/drivers` | Driver instance status |
| `GET` | `/_nextbridge/plugins` | Plugin status |
| `GET` | `/_nextbridge/metrics` | Prometheus text exposition |
| `GET` | `/_nextbridge/rules` | Current rules plus file path, format (`json` / `yaml` / `toml`), and content hash |
| `GET` | `/_nextbridge/config` | Current config plus file path and format (`json` / `yaml` / `toml`), with sensitive values redacted |
| `GET` | `/_nextbridge/summary` | Version, uptime, structured metrics, DB stats, and hot-reload key list |
| `GET` | `/_nextbridge/platforms` | Registered platform capabilities, channel field hints, and config JSON Schemas |
| `GET` | `/_nextbridge/logs` | Recent redacted in-memory log entries (`limit`, `level`, `source`) |
| `GET` | `/_nextbridge/audit` | Recent audit log entries (newest first) |
| `GET` | `/_nextbridge/bindings` | Query `/nb bind` user binding groups (`q` search filter) |
| `GET` | `/_nextbridge/stream` | SSE live stream (`log`, `bridge.message`, `driver.*`, `plugin.*`) |
| `GET` | `/_nextbridge/ui/` | Built-in shadcn/ui WebUI Console (when `plugins.admin.webui` is `true`); public sign-in page, `503` if not built |
| `GET` | `/_nextbridge/wallpapers` | Public sign-in manifest without administrator labels. `config: null` selects the default illustration. |
| `GET` | `/_nextbridge/wallpapers/{asset}` | Only currently published uploads are served. Other assets return `404`. |
| `GET` / `PUT` / `DELETE` | `/_nextbridge/admin/wallpapers` | Admin only: read, save or restore defaults. Send the returned `revision` in `If-Match` to reject stale updates with `409`. |

Wallpaper endpoints require both the Admin API and WebUI to be enabled. `PUT` accepts JSON with `items`, `rotationEnabled`, `intervalSeconds` (3–300), `order` (`sequential` / `random`) and `blurStrength` (0–48). Each item has `source: builtin` (`builtin: bridge` or `template`), `source: url` (`url`), or `source: upload` (`data` image Data URL for new uploads or `asset` to reuse a published image).

`/platforms` returns localized `name` and `channel_fields[].label` objects with `zh` and `en` keys alongside the original flat fields. Driver updates and deletions check the registry: invalid or unknown platforms return `400`, missing instances on known platforms return `404`. For a declared but not yet loaded external driver, validation checks structure without importing modules from a draft.

`/logs` defaults to 200 entries, capped at `log_memory_limit` from `/summary`. `/stream` uses native FastAPI SSE with automatic keep-alives. The hash from `/admin/config/raw` covers the bytes read in that request. Missing files, permission failures and invalid UTF-8 return `404`, `403` and `400` respectively. Known extensions determine the format; custom paths with unknown extensions are checked for JSON, TOML and YAML mappings, in that order.

## Rules

Rules are stored in the rules file (`rules.yaml` / `rules.json` / `rules.toml`), which remains the source of truth. Every write is validated, backed up (`.bak`), written atomically, then hot-reloaded.

| Method | Path | Description |
|---|---|---|
| `POST` | `/_nextbridge/admin/rules` | Append a single rule (body is one rule object) |
| `PUT` | `/_nextbridge/admin/rules` | Replace the whole rules list (body `{"rules": [...]}`) |
| `PUT` | `/_nextbridge/admin/rules/{id}` | Replace the rule with this id (drops omitted optional keys while preserving YAML rule comments) |
| `PATCH` | `/_nextbridge/admin/rules/{id}` | Merge the body into the rule with this id |
| `DELETE` | `/_nextbridge/admin/rules/{id}` | Delete the rule with this id |
| `POST` | `/_nextbridge/admin/rules/test` | Dry-run routing simulator: returns matched rules and rendered previews without sending. Shares matching, target selection, echo filtering and formatting with live routing; commands, send middleware and dispatch are not executed. |
| `GET` | `/_nextbridge/admin/rules/raw` | Read the raw on-disk rules file text (YAML / JSON / TOML) and hash; **includes full rule content**. |
| `POST` | `/_nextbridge/admin/rules/validate` | Validate `{"content": "..."}` raw rules text without writing to disk |
| `PUT` | `/_nextbridge/admin/rules/raw` | Validate, back up, and atomically save the full raw rules file, then hot-reload; supports `If-Match` / `expected_sha256` optimistic concurrency |

### Optimistic concurrency

To avoid clobbering an edit made outside the API, send the `sha256` you last read (from `GET /_nextbridge/rules`) as either the `If-Match` header or `?expected_sha256=<sha>`. If the file changed, the request fails with `409 conflict`. Pass `?force=true` to overwrite anyway.

## Configuration

| Method | Path | Description |
|---|---|---|
| `PATCH` | `/_nextbridge/admin/config` | Update hot-reloadable global keys (body is the key/value object, e.g. `{"command_prefix": "nb"}`) |
| `GET` | `/_nextbridge/admin/config/raw` | Read the raw on-disk config file text (YAML / JSON / TOML) and hash; **includes unredacted secrets**. Use HTTPS and restrict access to trusted administrators. |
| `POST` | `/_nextbridge/admin/config/validate` | Validate `{"content": "..."}` without writing to disk |
| `PUT` | `/_nextbridge/admin/config/raw` | Validate, back up, and atomically save the full raw config (optionally reloads and reports keys requiring restart) |
| `PUT` | `/_nextbridge/admin/config/global` | Merge a structured `global` object (`{"global": {...}}`), preserving masked secrets, validate, write and hot-apply hot keys; returns keys requiring restart |

`PATCH /_nextbridge/admin/config` only accepts these keys at runtime; anything else returns `400 not_hot_reloadable` with the allowed set in `details`:

`command_prefix`, `strict_echo_match`, `fuzzy_mention_match`, `mention_notify_control`, `send_timeout`, `sanitize_nickname`.

## Driver Configs & User Bindings

| Method | Path | Description |
|---|---|---|
| `PUT` | `/_nextbridge/admin/drivers/{platform}/{instance_id}` | Create or update a driver instance config (passing `***` for secrets keeps existing values) and reload drivers |
| `DELETE` | `/_nextbridge/admin/drivers/{platform}/{instance_id}` | Remove a driver instance config and stop it |
| `POST` | `/_nextbridge/admin/bindings` | Send `source` and `target` objects, each with string fields `instance_id` and `platform_user_id`. Link accounts on different instances or add an unbound account to an existing group. Returns `data.global_user_id` on success or `409` on conflict. |
| `DELETE` | `/_nextbridge/admin/bindings/{instance_id}/{platform_user_id}` | Unlink only the specified account and keep all other group members |

## Plugins

| Method | Path | Description |
|---|---|---|
| `POST` | `/_nextbridge/admin/plugins/{name}/enable` | Enable a plugin |
| `POST` | `/_nextbridge/admin/plugins/{name}/disable` | Disable a plugin |
| `POST` | `/_nextbridge/admin/plugins/{name}/restart` | `disable → unload → load → enable` |

Disabling a plugin whose dependents are still active fails with `409`.

## Drivers

| Method | Path | Description |
|---|---|---|
| `POST` | `/_nextbridge/admin/drivers/{instance_id}/restart` | Restart the driver with its current config |
| `POST` | `/_nextbridge/admin/drivers/{instance_id}/reload` | Re-read config and rebuild the driver instance |
| `POST` | `/_nextbridge/admin/reload/{instance_id}` | **Deprecated** alias for `restart` |

Reloading rebuilds the instance from the on-disk config. The HTTP mount path of a driver's webhook cannot be changed at runtime.

## Full reload

| Method | Path | Description |
|---|---|---|
| `POST` | `/_nextbridge/admin/reload` | Reload config, rules, and every changed driver |

## SIGHUP

Sending `SIGHUP` to the process performs the same full reload as `POST /_nextbridge/admin/reload`.

## Audit log

Every write operation and authentication failure is appended to `logs/audit.log` (rotated using the `global.log.*` rotation settings) as one JSON object per line, and emitted on the event bus as `audit.<event>`. Fields:

`ts`, `event`, `actor`, `source_ip`, `user_agent`, `target`, `before`, `after`, `result`, `error`.

`source_ip` is the ASGI peer address. `user_agent` is sanitized and capped at 256 characters; full headers are never stored. For `config.raw_update` and `driver.config_update`, `before` / `after` contain JSON strings with `changes` and `truncated`, each limited to 500 characters. Only changed fields are shown. Sensitive values and dynamic driver keys are masked. `[missing]` denotes absence; `[redacted]` denotes a masked value.
