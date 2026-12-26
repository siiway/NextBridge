# WebUI Console

NextBridge ships a built-in WebUI admin console built with **React 19, Tailwind CSS v4, and shadcn/ui (Base UI)** using standard Neutral light and dark themes. Production assets and fonts are pre-built and bundled offline in the repository—no external CDN or Node.js runtime is required.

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

- **Native shadcn/ui Sidebar & User Menu**: Built with shadcn/ui `Sidebar` and `Breadcrumb` primitives—the sticky header provides the sidebar toggle, breadcrumbs, Simulator shortcut, `⌘K` Command Palette, interactive live status popover, and reload button, while the grouped left sidebar links directly to Drivers, Plugins, Live Logs, Audit Log, and User Bindings with live count badges (`⌘B` / `Ctrl+B` to collapse to icon mode). The user settings menu (Settings, Theme, Language, Documentation, and Sign out) sits in the sidebar footer, opening upward when expanded and rightward when collapsed.
- **Smooth Page Transitions**: Route changes animate smoothly via the View Transitions API with a CSS fallback while keeping the sidebar and topbar anchored, preserving keyboard focus routing, and respecting `prefers-reduced-motion`.
- **Portal-Floating Combobox Controls**: Powered by Base UI `Combobox`, dropdown pickers in the rule editor, driver editor, simulator, and log module filter render inside floating portals with search filtering and custom value support—eliminating squeezed layouts inside sheets and dialogs.
- **Built-in Contextual Configuration Help**: Includes bilingual setup notes, channel field guides, and field descriptions for all 17 platform drivers, plus rule template variables and global config cheat sheets with direct links to [NextBridge Documentation](https://nextbridge.siiway.org/).

## Screens

- **Overview**: Displays build version/commit, live SSE status, and uptime alongside 4 rich KPI cards with progress bars and breakdowns (drivers & plugins health, message throughput & fan-out ratio, delivery reliability & log alerts, routing & storage stats), an interactive topology graph with live message pulses (with a pause/resume toggle), a driver health table with per-instance traffic, a platform traffic chart with send-issue badges, a system/database/plugin status panel, active routing rules ranked by hits, and a live activity and recent log snapshot.
- **Rules**: Filterable list of two-way (`connect`) and one-way (`forward`) rules with hit counts, a wide Sheet editor featuring Visual Form and JSON Source tabs, a template variable picker, live chat preview, and a Dry-Run Routing Simulator that never sends real messages.
- **Drivers & Plugins**: Monitor health, restart or reload drivers, toggle general plugins (with confirmation on dependency conflicts), and add, edit, or delete driver instance configs across 17+ platforms using a searchable platform Combobox (leaving a secret as `***` preserves the existing value).
- **Activity**: Real-time SSE redacted log stream with level and module Combobox filters, an audit log table, and searchable cross-platform user bindings (`/nb bind`) with one-click unbind.
- **Settings**: Organized into Appearance (System / Light / Dark, topology pulses, Simplified Chinese / English), Quick settings (the 6 hot-reloadable global options with detailed popovers), and Full config (validation, automatic `.bak` backups, restart-required notices, and a collapsible configuration reference accordion).

## Developing the Frontend

Running NextBridge does not require Node.js because built assets are committed under `services/webui_assets/`. After editing files in `webui/`, rebuild with:

```sh
pnpm --dir webui install
pnpm --dir webui run typecheck
pnpm --dir webui run build
```

Output is written directly to `services/webui_assets/`.
