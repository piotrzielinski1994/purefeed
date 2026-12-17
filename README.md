# PureFeed

Chrome and Firefox Manifest V3 extension that marks feed posts you already saw on Reddit (`www.reddit.com`), Wykop (`wykop.pl`) or X (`x.com`). It stores the ID (identifier) of each post you saw and hides that post when it shows again after a page reload.

## Prerequisites

- Node 26 and npm 11 (`mise.toml` pins `node = "26.13.1"`); run `mise install` in the repo root.
- Runtime dependencies: `react`, `react-dom` and `@pziel/pureui` (shared purestack UI), bundled into the popup only; the content and background scripts have none.

## Build

```sh
npm ci
npm run build
```

| Output                                | Use                       |
| ------------------------------------- | ------------------------- |
| `dist/chrome/`                        | Unpacked Chrome extension |
| `dist/firefox/`                       | Unpacked Firefox add-on   |
| `dist/purefeed-chrome-<version>.zip`  | Zip of `dist/chrome/`     |
| `dist/purefeed-firefox-<version>.zip` | Zip of `dist/firefox/`    |

## Install in Chrome

Needs Chrome >= 120 (`minimum_chrome_version` in the manifest).

1. Open `chrome://extensions`.
2. Turn on "Developer mode".
3. Click "Load unpacked" and select `dist/chrome`.

## Install in Firefox

Needs Firefox >= 128 (`strict_min_version` in the manifest).

1. Open `about:debugging#/runtime/this-firefox`.
2. Click "Load Temporary Add-on" and select `dist/firefox/manifest.json`.
3. Click the PureFeed toolbar icon -> "Grant access" and allow the 3 sites; reload tabs of the 3 sites opened before.

Firefox removes a temporary add-on when it restarts.

## Usage

- A post counts as seen after it stays visible for 1 s: at least 50% of the post, or a part that fills at least 50% of the viewport height.
- After a page reload, every post seen on an earlier page load gets `display: none` before the browser paints it, also posts added by infinite scroll (`.purefeed-seen` in `src/content/content.css`). Posts seen on the current page load stay visible until the next reload.
- Toolbar popup: purestack UI (`@pziel/pureui` tokens and components), light or dark after the system setting.
- Toolbar popup -> "PureFeed needs access to Reddit, Wykop and X." and "Grant access": shown when access to at least 1 of the 3 sites is missing (Firefox after install, Chrome after you withhold site access).
- Toolbar popup -> "Debug mode" switch: seen posts get a red outline instead of `display: none`. Open tabs switch at once (`storage.local` key `setting:debug`).
- Toolbar popup -> "Hide seen posts on <platform>" switch per platform (on by default): off stops hiding and recording on that platform. Open tabs switch at once.
- Toolbar popup -> "Pages" per platform:
  - "Post selector": CSS selector of one post, prefilled with the default from the table below; edit it when the site changes its markup. An empty or invalid selector falls back to the default.
  - Allowed paths: one regular expression per row, tested against path and query (`location.pathname + location.search`). Posts are hidden and recorded only on a page that matches a row, also after in-app navigation; an empty list allows every path. The optional selector of the matching row replaces the post selector on that page.
  - An invalid expression or selector shows "Invalid regular expression" or "Invalid CSS selector". "Add path" adds a row, "Remove" deletes it; changes save at once.
- Default allowed paths (used until the list of the platform is first changed):

  | Platform | Default allowed paths                                                 |
  | -------- | --------------------------------------------------------------------- |
  | Reddit   | `^/(best/\|hot/\|new/\|top/\|rising/)?(\?\|$)`, `^/r/(popular\|all)/` |
  | Wykop    | `^/(strona/\d+/?)?(\?\|$)`, `^/wykopalisko`, `^/hity`, `^/mikroblog`  |
  | X        | `^/home(\?\|$)`                                                       |
- Toolbar popup -> seen count per platform (entries younger than 30 days) and "Clear history": deletes every seen post after an in-popup confirm; open tabs show their posts again at once.
- Toolbar badge: number of posts hidden (or outlined in debug mode) on the current page load of the tab; empty at 0, `999+` above 999.

| Platform | Default post selector                                                    | Hidden element                    | Stored ID                         |
| -------- | ------------------------------------------------------------------------ | --------------------------------- | --------------------------------- |
| Reddit   | `shreddit-post[id^="t3_"]`                                               | wrapping `article`, else the post | `t3_<id>`                         |
| Wykop    | `section.link-block[id^="link-"], section.entry[id], section.thread[id]` | the post (top-level threads only) | `link-<id>`, `entry-<id>`         |
| X        | `article`                                                                | the post                          | `<id>` from `/<user>/status/<id>` |

## Privacy

- Data stays in the browser: `storage.local` keys `seen:<platform>:<YYYY-MM-DD>` (UTC day), each mapping post ID to the time the post was seen.
- Entries older than 30 days are not used; the background deletes them on browser start, on "Clear history", or on the first seen post of a platform on a later day.
- Settings: `storage.local` keys `setting:debug`, `setting:enabled:<platform>` `setting:allow:<platform>` (list of allowed path expressions, each with an optional selector) and `setting:selector:<platform>` (post selector).
- No network requests, no telemetry.

## Limitations

- X selectors are confirmed on a logged-out profile page (`x.com/NASA`) and the logged-in home feed (`x.com/home`), both on 2026-12-16; reposts and replies are not confirmed.
- Comments and replies are not tracked.
- In-app navigation without a reload does not mark posts; reload the page.
- `old.reddit.com` and `twitter.com` are not supported.

## Development

| Command                | Purpose                                    |
| ---------------------- | ------------------------------------------ |
| `npm run lint`         | Biome lint and format check                |
| `npm run typecheck`    | TypeScript check                           |
| `npm test`             | Vitest unit tests                          |
| `npm run build`        | Build `dist/`                              |
| `npm run lint:firefox` | `web-ext lint` of `dist/firefox`           |
| `npm run verify`       | Lint, typecheck, test, build, Firefox lint |
