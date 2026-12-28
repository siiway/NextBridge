# WebUI Console

NextBridge’s admin console uses [shadcn-ui-template](https://github.com/LeiSureLyYrsc/shadcn-ui-template/tree/c21c647ff1fd69229f58703b5f18ca02fc7f2f80) (React 19, Tailwind CSS v4 and shadcn/ui Radix Nova). Docker images include the console. **For source installations, build the frontend first** as described below. API-only installations can skip this step.

## Enabling the WebUI

The WebUI reuses the Admin API switch and credentials in `config.yaml` / `config.json` / `config.toml`:

```yaml
global:
  plugins:
    admin:
      enable: true
      user: admin
      password: change-me
      webui: true # defaults to true; set false to expose the API only
```

When `global.plugins.admin.enable` is `true` and `global.http.enable` is left as `unset`, NextBridge automatically starts the shared HTTP server even if no webhook driver is mounted. Setting `global.http.enable` to `false` disables both the HTTP server and WebUI.

Open `http://<host>:<http.port>/_nextbridge/ui/` after startup. When `/` is not mounted by any driver, visiting `/` redirects straight to `/_nextbridge/ui/`.

## Authentication & Security

- The WebUI provides a dedicated sign-in screen backed by an `HttpOnly; SameSite=Strict` signed session cookie (12-hour TTL). Passwords are never stored in browser `localStorage`.
- Failed login attempts are rate-limited per IP (8 failures within 5 minutes returns `429`).
- HTTP Basic Auth remains fully supported for `curl`, automation scripts, and Prometheus scraping.
- Every write action and failed authentication is recorded in `logs/audit.log`, and secrets in the live log stream are redacted to `***`.

::: tip Reverse proxy deployments
Assets are loaded with relative paths and automatically respect `global.http.root_path`. When proxying the SSE stream (`/_nextbridge/stream`), disable response buffering (e.g. `proxy_buffering off;` in Nginx).
:::

## Highlights

- **Desktop and mobile navigation**: Use `Ctrl+B` / `⌘B` to collapse the sidebar and `Ctrl+K` / `⌘K` for the command palette. On mobile, use the floating dock for frequent destinations and Menu for full navigation and account settings.
- **Appearance**: Sign-in and console screens share light, dark and system modes. Page transitions stay within the content area; circular theme transitions respect reduced motion preferences.
- **Searchable pickers**: Rule and driver editors, the simulator and log filters use floating menus so searching does not resize the sheet.
- **Built-in Contextual Configuration Help**: Includes bilingual setup notes, channel field guides, and field descriptions for all 17 platform drivers, plus rule template variables and global config cheat sheets with direct links to [NextBridge Documentation](https://nextbridge.siiway.org/).

## Screens

- **Overview**: Displays build version/commit, live SSE status, and uptime alongside 4 rich KPI cards with progress bars and breakdowns (drivers & plugins health, message throughput & fan-out ratio, delivery reliability & log alerts, routing & storage stats), an interactive topology graph with live message pulses (with a pause/resume toggle), a driver health table with per-instance traffic, a platform traffic chart with send-issue badges, a system/database/plugin status panel, active routing rules ranked by hits, and a live activity and recent log snapshot.
- **Rules**: Filterable list of two-way (`connect`) and one-way (`forward`) rules with hit counts, a wide Sheet editor featuring Visual Form and JSON Source tabs, a template variable picker, live chat preview, and a Dry-Run Routing Simulator that never sends real messages.
- **Drivers & Plugins**: Monitor health, restart or reload drivers, toggle general plugins (with confirmation on dependency conflicts), and add, edit, or delete driver instance configs across 17+ platforms using a searchable platform Combobox (leaving a secret as `***` preserves the existing value).
- **Activity**: Real-time SSE redacted log stream with level and module Combobox filters, an audit log table, and searchable cross-platform user bindings (`/nb bind`) with one-click unbind.
- **Settings**: Organized into Appearance (System / Light / Dark, topology pulses, Simplified Chinese / English), Quick settings (the 6 hot-reloadable global options with detailed popovers), and Full config (validation, automatic `.bak` backups, restart-required notices, and a collapsible configuration reference accordion).

## Developing the Frontend

Git tracks frontend sources and the lockfile in `webui/`, not generated assets. A separate Node.js stage in the Dockerfile installs locked dependencies, type-checks and builds the UI. Only static assets are copied to the Python image. The running console needs neither Node.js nor a font or script CDN.

For source deployments or after frontend changes, run these commands at the repository root using Node.js 24 and pnpm 11.17.0:

```sh
pnpm --dir webui install --frozen-lockfile
pnpm --dir webui run typecheck
pnpm --dir webui run build
```

Git ignores the output directory `services/webui_assets/`. If the WebUI is enabled but not built, its entry point returns HTTP 503 with build instructions. The Admin API remains available. Refresh after building. For development, `pnpm --dir webui run dev` proxies `/_nextbridge` to `http://127.0.0.1:9080` by default.
