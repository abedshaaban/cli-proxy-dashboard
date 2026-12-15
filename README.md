# CLI Proxy Dashboard

A custom management panel for CLIProxyAPI. The dashboard combines request traffic, account routing and quota resets in one view. It runs as a single `management.html` file served by your existing proxy.

![Dashboard showing sample traffic, a primary account and a rate-limited reserve](docs/dashboard.png)

The screenshot uses fictional accounts. The panel is based on [CLI Proxy API Management Center v1.29.6](https://github.com/router-for-me/Cli-Proxy-API-Management-Center/releases/tag/v1.29.6) and was tested with CLIProxyAPI 8.1.19. Other versions may use different API responses.

## Install

The checked-in [management.html](management.html) is ready to use. You need Git and Python 3.9 or newer for the commands below. Node.js is only needed for the optional browser tests.

On a Homebrew installation with the default static directory, run the following.

```sh
git clone https://github.com/abedshaaban/cli-proxy-dashboard.git
cd cli-proxy-dashboard
python3 install.py "$(brew --prefix)/etc/static"
```

For other setups, replace `"$(brew --prefix)/etc/static"` with the directory from which CLIProxyAPI serves `management.html`. The installer saves the first existing panel as `management.before-dashboard.html` and replaces only `management.html`. It leaves proxy settings, credentials and routing untouched.

Reload [the local management panel](http://localhost:8317/management.html#/) or use your configured host and port. If your proxy automatically updates the management panel, an upstream update may replace this file.

## Update and restore

From the cloned repository, pull the latest dashboard and reinstall it.

```sh
git pull --ff-only
python3 install.py "$(brew --prefix)/etc/static"
```

To restore the original panel, use the same static directory.

```sh
python3 install.py --restore "$(brew --prefix)/etc/static"
```

## What the dashboard shows

- Traffic totals and ten-minute intervals come from the proxy. When file logging is enabled and recognized request entries are available, the feed displays recent request metadata instead.
- The route diagram uses account priorities, availability and the configured strategy. It illustrates expected routing. The percentages summarize recent traffic.
- Claude accounts show five-hour and seven-day usage, reset times and a quota timeline. The panel can query usage through the proxy and cache quota responses in browser storage.
- Light, white and dark themes share the same layout. Sections appear immediately. Quick Start stays reachable at `#/quick-start` and is omitted from the sidebar.

## Customize

Edit [src/monitor.js](src/monitor.js) for the dashboard, [src/monitor.css](src/monitor.css) for styling and [src/panel.js](src/panel.js) for the React adapter. The HTML fragments in [src](src) customize the header, sidebar, original hero and logout confirmation.

```sh
python3 assemble.py
python3 assemble.py --check
```

The assembler downloads the pinned upstream release with curl and verifies its SHA-256 digest before applying the changes. Use `--upstream /path/to/original/management.html` for an offline build. The integration depends on this exact release. Porting to another release requires reviewing the bindings in `assemble.py` and `src/panel.js`. Commit the updated `management.html` with source changes.

## Test

With Node.js 20 or newer, run the following from the repository root.

```sh
npm ci
npx playwright-core install chromium
npm test
```

The tests use simulated API responses in Chromium. They check the themes, mobile layout, chart, quota controls, sidebar, scroll behavior, navigation and both request feed modes. Test screenshots go into the ignored `preview/` folder.

## Attribution

The management panel includes code from [Router-For.ME](https://github.com/router-for-me/Cli-Proxy-API-Management-Center). Its [MIT license and copyright notice](LICENSE.upstream) are included.
