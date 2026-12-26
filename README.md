# dsh-account-balance

English · [简体中文](README.zh-CN.md)

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-blue.svg)](LICENSE)
[![Version](https://img.shields.io/badge/version-0.2.1-green.svg)](package.json)

A small, dependency-free DeepSeek Harness Desktop plugin that puts your **topped-up account balance** and the current **Beijing peak / off-peak tier** directly below **技能中心 (Skills Center)** in the sidebar.

> `充值余额（谷）38.00`

No page scraping, no separate API key, and no telemetry. The plugin reads the same official account balance service used by DSH's own **Settings → Account & balance** screen.

## Features

- **Official topped-up balance** — reads the primary CNY wallet through DSH's `account.getBalance(...)` service. Bonus / granted balances are never added to the number.
- **Honest formatting** — at most two decimals, truncated (not rounded up). A positive balance below ¥0.01 is shown as `<¥0.01`, never as a misleading zero. Unavailable or stale values are never shown as `0`.
- **Red peak, green valley** — every `峰` is red and every `谷` is green in the Chinese sidebar label and detail copy, including the tier badge and its dot. English detail copy highlights `Peak` in red and `off-peak` in green. The red and green adapt to DSH's light/dark ink and surface tokens, keep text contrast in mind, and never change the label text, icons, or selection behavior.
- **Peak / off-peak estimate** — Beijing time (Asia/Shanghai), with official 2026–2027 Chinese statutory holidays built in. Outside the covered years the tier is reported as unknown instead of guessed.
- **Configurable auto-refresh** — one timer refreshes both the balance and the tier every _n_ whole minutes. _n_ is configurable from **1 to 1440**, defaults to **1**, and is saved in this plugin's own `localStorage` key (`dsh-account-balance:refresh-minutes:v1`).
- **Thoughtful states** — saving immediately refreshes once and restarts the countdown; invalid or unsaved input never changes the active interval; storage failures, signed-out state, malformed balances and timeouts are surfaced honestly.
- **Bilingual UI strings** — Simplified Chinese and English.
- **Tiny footprint** — one host no-op, one browser module, an SVG icon and zero third-party runtime dependencies.

## Preview

```text
DeepSeek Harness sidebar
────────────────────────────────────
 插件
 自动化任务
 技能中心
 充值余额（谷）38.00   ← this plugin
 更多

Clicking the row opens:
 账号余额
   充值余额                    ¥38.00
   更新于 12:42              [Refresh now]
   当前时段            谷时 · lower rate
   自动刷新
   每 [ 1 ] 分钟             [Save]
```

## Install

Requirements: a recent DeepSeek Harness **Desktop** build. Tested on DSH `0.3.0-rc.5`, Windows desktop.

The plugin is installed from source with DSH's plugin manager — it is not published to npm by this repository.

```sh
git clone https://github.com/Kurt-95/dsh-account-balance.git
```

Then, in DeepSeek Harness, install the cloned **local directory** with `plugin_manager` → `install_bundle`, using a `file:` target pointing at it. For example, in a DSH session:

```text
Use plugin_manager to install the local plugin at file:/absolute/path/to/dsh-account-balance
```

DSH copies the package into the active desktop profile. The plugin normally appears without restarting; reopen the app if your build does not hot-apply new plugins. After `git pull`, reinstall the local directory so the profile copy is updated (it is not linked live).

There is no build step and nothing to install with npm to use the plugin.

## Use

1. Find **充值余额（…）** directly below **技能中心** in the sidebar. The value in parentheses is the current tier: `峰` (peak) is shown in red and `谷` (off-peak) in green.
2. Click the row to open the balance page.
3. **立即刷新 / Refresh now** forces one fetch immediately without changing the saved interval.
4. Under **自动刷新 / Automatic refresh**, enter a whole number of minutes from `1` to `1440` and select **保存 / Save**. Saving refreshes the balance once, recomputes the tier, and restarts the timer at the new interval.
5. The setting persists in local browser storage. If storage is blocked, the plugin explicitly says the interval applies to this session only.

The plugin also refreshes when the official account screen requests a refresh (`account-ui/refresh`), when the page becomes visible again, and when the window regains focus, subject to a short throttle. Only one request is in flight at a time; requests time out after 18 seconds and a failed request never leaves a stale amount on screen.

## Peak and off-peak rules

According to the [official DeepSeek API pricing documentation](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/), verified on 2026-12-26:

- **Peak:** Monday–Friday in Beijing time, excluding Chinese statutory holidays, **09:00–12:00** and **14:00–18:00**.
- **Off-peak:** all other times, including weekends and statutory holidays all day.

Holiday dates are checked against the official State Council notices for [2026](https://www.gov.cn/zhengce/zhengceku/202511/content_7047091.htm) and [2027](https://www.gov.cn/zhengce/content/202611/content_7085101.htm). These dates are compiled into the client; it does not fetch holiday data at runtime. The tier label is an estimate for convenience — **actual billing and prices are determined solely by DeepSeek**. A refresh updates both balance and tier; the label can therefore change at the next scheduled refresh rather than at the exact clock boundary.

## Privacy and permissions

- Uses the already signed-in DSH account service; it does not ask for, read or store passwords, tokens or phone numbers.
- Makes no direct HTTP calls to third-party servers, loads no remote scripts and sends no analytics or telemetry.
- Reads only the primary balance value for display and stores only the refresh interval in this plugin's own local-storage key.
- Nothing is written to your DSH configuration other than what the official plugin manager does when installing the package.

## Project layout

```text
client.js                 browser entry: sidebar item, detail UI, formatting, tier rules, timer
index.js                  empty host entry used to load the client bundle
cordis.patch.yml          bundle registration
icon.svg                  original wallet line icon
locale/                   DSH locale metadata
tests/client.test.mjs     node:test unit & lifecycle tests (no test dependencies)
package.json
README.md / README.zh-CN.md
LICENSE
```

## Development

Node.js 24 is used for the test runner; the plugin itself ships as plain JavaScript with no build step.

```sh
node --check client.js
npm test
```

The suite has 18 tests covering balance formatting and validation, official wallet selection, Beijing peak boundaries, weekends and statutory holidays, unknown-year fallback, refresh-interval validation and persistence, degraded storage, timer/account-lifecycle behavior with a fake clock and fake React/DOM, and the color semantics/scope for peak and valley copy and the sidebar label. The `--test-isolation=none` flag avoids child-process spawning in restricted environments.

Run the same two commands before opening a pull request. When changing the UI or refresh behavior, also test in a real DSH desktop window, including a save → wait for an automatic refresh → reopen the detail page. See [CONTRIBUTING.md](CONTRIBUTING.md) for the short checklist.

## Compatibility and limitations

- Built against DSH `0.3.0-rc.5` on Windows. It relies on DSH's official account service plus client extension APIs (`slots`, `locale`, `account-ui/refresh`); later DSH releases may change those interfaces.
- DSH exposes the sidebar label as host-owned plain text. The Chinese sidebar colors are applied without replacing that text or its accessible name, and DSH Forced Colors mode falls back to system text color. The English sidebar label remains host-default ink; the English detail copy is color-coded.
- Only the original 2026–2027 holiday tables are embedded. Unknown years degrade gracefully rather than silently producing a wrong tier.
- Tests and the current release were verified on Windows; macOS/Linux DSH builds were not tested.
- An account whose official balance is negative is formatted conservatively by truncating toward zero at two decimals; normal positive top-up balances follow the official display/truncation behavior.
- This is a personal, community-made plugin and is not affiliated with or endorsed by DeepSeek.

## License

This repository is licensed under the **MIT + NO CLAUDE License (MITNC-1.0)**, SPDX identifier `LicenseRef-MITNC-1.0`. See [LICENSE](LICENSE) for the complete terms. Copyright (c) 2026 Kurt-95.

The MITNC-1.0 text is the frozen original published by [the-shop/mitnc](https://github.com/the-shop/mitnc/blob/c60939f0d38bcd3368c16680de33d2cf96adb87a/LICENSE); only the copyright holder line was changed, as the upstream guidance provides. The upstream project has since introduced MITNC-1.1, while this repository intentionally stays on the explicit **No Claude** version requested for it.

**License classification:** MITNC-1.0 keeps MIT-style permissions for everyone except Anthropic, PBC and its affiliates, and excludes Anthropic's agents and automated systems. Because it discriminates against specific parties, it is **source-available, not OSI-approved open source**. The source is public and available for use, modification and redistribution by non-excluded parties on the terms in [LICENSE](LICENSE). This is not legal advice; consult qualified counsel for your jurisdiction.
