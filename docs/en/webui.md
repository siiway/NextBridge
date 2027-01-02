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

- The WebUI provides a dedicated sign-in screen backed by an `HttpOnly; SameSite=Strict` signed session cookie (12-hour TTL). Passwords are never stored in browser `localStorage`. Set `global.plugins.admin.session_ttl_seconds` to change the lifetime.
- Failed login attempts are rate-limited per IP (8 failures within 5 minutes returns `429`).
- HTTP Basic Auth remains fully supported for `curl`, automation scripts, and Prometheus scraping.
- Every write action and failed authentication is recorded in `logs/audit.log`, and secrets in the live log stream are redacted to `***`.

::: tip Reverse proxy deployments
Assets are loaded with relative paths and automatically respect `global.http.root_path`. When proxying the SSE stream (`/_nextbridge/stream`), disable response buffering (e.g. `proxy_buffering off;` in Nginx).
:::

## Highlights

- **Navigation**: Press `Ctrl+B` / `⌘B` to collapse the sidebar. Use `Ctrl+K` / `⌘K` to open the command sheet and find a page, rule ID or driver instance, run the simulator or reload configuration. Select the connection indicator for service status. On mobile, tap or hold and slide across the dock; Menu opens all destinations.
- **Appearance and sign-in wallpapers**: The NextBridge bridge illustration is the default. In Settings → Appearance → Sign-in wallpaper, choose images, blur and rotation, select Save to server, then refresh or open the sign-in page to see the result.
- **Searchable pickers**: Rule and driver editors, the simulator and log filters use floating menus so searching does not resize the sheet.
- **Built-in Contextual Configuration Help**: Includes bilingual setup notes, channel field guides, and field descriptions for all 17 platform drivers, plus rule template variables and global config cheat sheets with direct links to [NextBridge Documentation](https://nextbridge.siiway.org/).

## Screens

In the rule editor, choose a QQ group or private chat before entering the corresponding ID. Switching chat types clears the previous ID. For Yunhu, choose `group` (default) or `user`. New driver instance IDs must be unique across all platforms.

- **Overview**: Throughput, delivery reliability, healthy drivers and routing metrics appear above the topology and platform traffic chart. Select a node to filter drivers or a link or rule name to edit its rule. Tabs below show drivers, rules, live activity and system details.
- **Rules**: Filter by direction, instance and keywords. Select a rule ID for details or use its row menu to edit channels, filters and message templates in separate sections or switch to source mode. The simulator shows matches and delivery previews without sending messages.
- **Drivers & Plugins**: Filter by platform, source and status. Inspect details, restart or reload drivers and enable or disable plugins. The driver editor generates fields for the selected platform. Blank or masked (`***`) secret fields retain their previous values.
- **Activity**: View, pause or copy SSE logs, search audit entries by event and outcome, compare changes in the details panel, and manage account bindings. Select two different instances and enter platform user IDs to link accounts or add one to an existing group. Unlinking removes only the selected account. Audit search includes User-Agent. When `global.log.memory_limit` exceeds 300, select Load buffered history to browse older in-memory entries by page.
- **Settings**: Edit hot-reloadable options in Quick settings, edit other restart-required global options through the Global settings form, and edit the full config and full rules files. Raw files, including secrets, are only requested when explicitly opening those tabs. Editors can be resized by dragging, validate before saving, check for conflicts, create `.bak` backups, and report restart requirements. Unsaved changes prompt to save, discard, or cancel when switching pages or tabs.

## Wallpaper storage and privacy

Settings live in `webui/wallpapers.json` and uploads in `webui/wallpapers/` under `NEXTBRIDGE_DATA_PATH` (default `data/`, mounted by Docker Compose). Other devices see changes the next time they open or refresh the sign-in page. Restarts and frontend builds preserve these files. Reset immediately restores the built-in default and removes retired uploads.

Use up to 20 JPEG, PNG, WebP, AVIF or GIF images, each up to 2 MB and 24 megapixels. Allow for Base64 overhead (about one third) in reverse proxy body limits. The first custom image replaces the default.

**Sign-in wallpapers are public.** Do not use private photos or URLs containing credentials. HTTPS links and same-site paths are stored as URLs and requested by each visitor’s browser, not downloaded by the server.

## Developing the Frontend

Git tracks frontend sources and the lockfile in `webui/`, not generated assets. A separate Node.js stage in the Dockerfile installs locked dependencies, type-checks and builds the UI. Only static assets are copied to the Python image. The running console needs neither Node.js nor a font or script CDN.

For source deployments or after frontend changes, run these commands at the repository root using Node.js 24 and pnpm 11.17.0:

```sh
pnpm --dir webui install --frozen-lockfile
pnpm --dir webui run typecheck
pnpm --dir webui run build
```

Git ignores the output directory `services/webui_assets/`. If the WebUI is enabled but not built, its entry point returns HTTP 503 with build instructions. The Admin API remains available. Refresh after building. For development, `pnpm --dir webui run dev` proxies `/_nextbridge` to `http://127.0.0.1:9080` by default.
