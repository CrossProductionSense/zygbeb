# QBit Engine agent guide

QBit Engine is a local Rust research engine. The connected AI client supplies the reasoning. The engine owns calculations and session permissions. It does not install or host a language model.

## Connect a model

Run the PowerShell helper in this desktop workspace. Start by running .\qbit.ps1 connect. The demo uses 3,900 synthetic bars. The CLI and MCP transports use the same local server.

- **MCP over stdio**. Run QBitEngine.exe with the single argument mcp. [mcp.json](../mcp.json) contains the server entry for clients using an mcpServers object. [codex-mcp.toml](../codex-mcp.toml) contains the Codex configuration fragment. Merge only this server entry, preserving unrelated client settings. Replace the example path with the absolute path to your own build. Client support varies. No account, provider or key is configured by this package.
- **CLI**. Run QBitEngine.exe agent followed by the tool name and a single JSON object, or a dash to read JSON from stdin. The result goes to stdout. Errors go to stderr with a nonzero exit. Run QBitEngine.exe map for the JSON tool catalog, even with the server stopped.
- **Local HTTP**. POST to http://127.0.0.1:38427/tools with application/json, the X-Qbit header set to local and a body containing name and arguments. Inspect result or error. This is the same interface that the CLI and MCP bridge use. Requests are limited to 16 KiB. Use the documented tools only. The operator controls panel settings.

An agent using Claude, Codex, DeepSeek, Qwen, GLM, Kimi or another provider needs a local host that can start MCP processes, execute commands or call local HTTP. A remote chat site cannot directly reach the user's loopback address. Do not expose this server publicly. No vendor receives data automatically. Your host may forward tool outputs to its provider. Check data permissions before doing so.

## Research workflow

1. Call describe_engine and inspect_ui. Check the dataset hash, dates, model of execution, access flags and current workspace. The workspace snapshot comes from the most recent visible tab and may be stale. When no visible tab has reported, it is null.
2. If the user requests only a preview, call preview_bars or raw_bars. For a proposal, call prepare_orb. Set show to true when the user wants to see the preview or settings. These actions never run a simulation. Do not convert a preview, setup request or code review into a historical test.
3. Only run a historical test when the user requests it and access.allow is true. The user controls **Agent access → Enable agent runs** in the UI. That switch applies to all local model clients for the current server session. It starts off. The separate reserve switch controls 2023 onward. Do not work around either switch.
4. Submit the same resolved configuration to run_orb, including start, split, end and execution costs. Omitted fields take the defaults from describe_engine, including the loaded dataset’s date range. Set show to true to open the resulting report. Capture trial.id. Never discard failures or reset the register.
5. Inspect read_run, including skipped outcomes and stress results. Use list_runs to count tests. Compare like periods and costs, disclose reuse of validation data, and report inconclusive findings. A missing outcome is not zero. No live orders, brokerage credentials, upload workflow or arbitrary code execution are provided by the engine.

## Safe preview commands

Run the following from the desktop project. Use only the calls appropriate to the request. The first is enough for setup.

~~~powershell
.\qbit.ps1 connect
.\qbit.ps1 describe_engine
.\qbit.ps1 inspect_ui
.\qbit.ps1 preview_bars '{"date":"2022-12-30","from":"09:30","limit":30,"show":false}'
.\qbit.ps1 raw_bars '{"date":"2022-12-30","from":"14:30","limit":10}'
.\qbit.ps1 prepare_orb -JsonFile .\orb-draft.json
.\qbit.ps1 list_runs
~~~

Use one UI action at a time. The visible workspace polls about every two seconds. Only the latest pending display event is retained. A new editor request can replace an unsaved draft. Check inspect_ui before changing a user's screen.

## Tool contract

[TOOL_MAP.json](../TOOL_MAP.json) contains actual input schemas. [ARCHITECTURE.md](ARCHITECTURE.md) points to modules and extension points. [README.md](../README.md) defines fill and statistical assumptions.

| Tool | Meaning |
|---|---|
| validate_run | Review a saved trial with optional starting capital and detail. |
| prop_plans | Read the eight editable evaluation presets. |
| simulate_prop | Apply a rule set to saved fills with agent runs enabled. |
| describe_engine | Dataset bounds and hash, version, default settings, permissions and schemas |
| inspect_ui | Latest visible browser view, date, draft, selected report, timestamp and engine access |
| preview_bars | One date, from in ET, 1–390 minutes. Returns OHLCV arrays with columns, contract, flags and missing minutes. show opens the whole session chart. |
| raw_bars | One UTC date, from in UTC and 1–1440 original CSV rows, including overnight. Results stop at midnight. |
| prepare_orb | Validate config and price round-trip assumptions. Does not evaluate a strategy. |
| run_orb | Authorized simulation and chronological evaluation. Returns trial ID, summaries, uncertainty and exclusion counts. |
| list_runs | Visible trial register. An incomplete run lacks stats. |
| read_run | A 13-digit string id. offset starts at zero, limit defaults to 25 and is capped at 100 per array. Both trades and skipped use the same offset. |
| show_ui | Switch workspace to market, live, options, strategy, validation, prop, trades, history or agents. |
| live_status | Read the local Rithmic Paper feed state, session label, active symbols, catalog (systems, gateways, 56 futures) and last tick time. Read-only. |
| live_quote | Latest bid/ask/last and session stats for one live symbol (default NQ). Read-only. |
| live_bars | Bars for one symbol with optional `tf` (15s/1m/5m) and `range` (60m/120m/390m/prev/1d/1w/1m); legacy `minutes` 1–1440 still works. Each bar is `["HH:MM", o, h, l, c, volume, epochSec, delta, deltaKnown]`; with quote and session stats. Read-only. |
| live_trades | Large trade prints (Big Trades) for one symbol/range with `min`, `max`, and optional standard-deviation autofilter (`sd`, `sd_window` session/weekly/monthly). Each print is `[epochMs, price, size, side]` (side 1 buy, -1 sell, 0 unknown). Read-only. |
| live_book | Depth ladder for one live symbol: up to 24 `bids` (best first), 24 `asks` (best first), `best_bid`, `best_ask`, `spread`, `bid_total`/`ask_total`, `bid_levels`/`ask_levels`, `last`, `last_size`, `has_book`, `full_depth`. Book requests use the resolved contract symbol; falls back to best bid/ask only before the contract resolves or if Rithmic sends no levels. Read-only. |
| options_status | SPX options exposure feed state: live session/rev, complete-through, archive sessions, all available streams, exposure choices and expiration buckets. Read-only. |
| options_heatmap | SPX options exposure heatmap data over ES. `exposure`: gamma, vanna, charm, delta, dex-retail, dex-pros, dex-firms, dex-brokers or dex-all. `bucket`: all, 0dte, next_expiry, 0_7dte, this_week, week_rest, opex, eom, expiry_2, expiry_3 or expiry_4. Optional `date` (YYYY-MM-DD archive), `rev`, and `since` (Unix ms, only newer frames). Returns per-minute frames with `t`, `spot`, `net` per strike (`s` per frame when the axis varies). Read-only. |

All config clocks are HH:MM ET. Dates are YYYY-MM-DD. Range length is 1–180 minutes, quantity 1–100, entry uses close or touch, direction uses both, long or short. Stop uses edge, mid or fixed. stop_points is a quarter-point increment from 0.25 through 5000. target_r is 0 for no target, otherwise 0.1–20. Fees are USD per side per contract with at most two decimals. Slippage is integer ticks per side. Unknown config fields are rejected.

## Maintain the engine

Keep research logic in Rust and browser code for display and interaction. Test changes with generated bars before considering any historical runs. Never rewrite original CSVs or saved trials. Review changes to data identifiers, assumption defaults, time semantics and holdout access. Increment the package version when changing behavior and regenerate the tool map and checksums. All calculations should be reproducible from the saved trial metadata and source hash.


## Version 0.5–0.6 · SPX options exposure heatmap

- The **Options** tab renders per-minute SPX options exposure by strike beside live **ES** price, using the third-party feed at `https://options-data.orderflowtrading.net`. The bridge (`bridge/OptionsFeed.cs`, `bridge/MsgPack.cs`) fetches gzip+msgpack chunks over IPv4, verifies SHA-256, decodes `strikes.<greek>.<class>.<bucket>` into frames (`calls + puts` per strike) and caches chunks; it exposes `/options/status` and `/options/heatmap` on `127.0.0.1:38428`.
- `options_status` takes `{}`. It reports `session`, `rev`, `completeThrough`, `sessionCount`, `firstSession`, `lastSession`, `sessions`, the 156 `streams`, the `exposures` list and `buckets` list. It is read-only and does not touch the NQ CSV or saved trials.
- `options_heatmap` takes optional `exposure`, `bucket`, `date`, `rev`, `since`. Frames are `{t: unixMs, spot, net: [..]}`; when the strike axis varies per frame each frame also carries `s: [strikes]`, otherwise a single top-level `strikes` array is returned. `exposure` maps to `strikes.gex.mm`, `strikes.vex.mm`, `strikes.cex.mm` or `strikes.dex.<class>`; `dex-all` sums `procust` and `nonprocust`. `bucket` is the feed's own expiration alias (`0dte` = today, `all` = every listed expiry). Use `since` for incremental polling.
- The UI overlays the heatmap on ES 1-minute candles from the bridge. Strikes are shifted by the ES–SPX basis (median of matched minutes, or latest ES minus spot as fallback) so cells align with ES price. Settings follow the usual exposure-heatmap model: exposure type, expiration bucket, colour scheme, brightness, contrast; the Options tab also has a session picker for the ~5-month archive and a time-window selector. No option quotes, IVs or chains are fetched; no orders are placed.
- The feed is third-party and unauthenticated. It is SPX-only and currently covers `2026-07-14` onward (~112 sessions at 0.6.0), so it starts after the historical NQ CSV ends and is intended for live/forward analysis.

## Version 0.3–0.4 · Live Rithmic Paper feed

- With the optional SDK build, the Live tab streams Rithmic Paper quotes and candles through the local bridge `live\QBitEngineLive.exe` (`127.0.0.1:38428`). The engine proxies it; nothing is sent to Rithmic except the login and market-data subscriptions. Indicator maths (VWAP, bands, CVD, volume MA) and the order-book ladder are computed in the browser from the bars and prints.
- `live_status` takes `{}` and returns the bridge state (`unconfigured`, `connecting`, `connected`, `disconnected`, `error`, or `offline` when the bridge is not running), the session label, active symbols, `catalog` (systems/gateways and all 56 futures with exchange, name and group), capabilities and the current message. It never throws when the bridge is offline.
- `live_quote` accepts optional `symbol` and returns the latest top-of-book quote, last trade, session open/high/low/volume and change since the 18:00 ET session open.
- `live_bars` accepts optional `symbol`, `tf` (`15s`, `1m`, `5m`; default `1m`) and `range` (`60m`, `120m`, `390m`, `prev`, `1d`, `1w`, `1m`; default `390m`). Legacy `minutes` (1–1440) maps to an equivalent range. Bars are in New York time, ascending, as `["HH:MM", o, h, l, c, volume, epochSec, delta, deltaKnown]`; `prev` is the previous completed 18:00–17:00 ET session. Gaps are not filled. The bridge chunks history because Rithmic caps a replay at ~10k bars.
- `live_trades` accepts `symbol`, `tf`, `range`, `min` (default 10), `max` (0 = none), `sd` (std-dev multiplier, 0 = off) and `sd_window` (`session`, `weekly`, `monthly`). Prints are `[epochMs, price, size, side]`; `side` is 1 for buy-aggressor, -1 for sell-aggressor, 0 unknown. The autofilter requires size ≥ mean + sd·std of the trade's own session/week/month bucket (buckets with <10 prints skip the filter). Trade prints exist only for the current session on this paper account.
- `live_book` accepts optional `symbol` and returns `bids` (best first, up to 24), `asks` (best first, up to 24), `best_bid`, `best_ask`, `spread`, `bid_total`, `ask_total`, `bid_levels`, `ask_levels`, `last`, `last_size`, `has_book` and `full_depth`. The bridge subscribes to Rithmic's order-by-order (DBO) stream using the **resolved contract symbol** (e.g. `NQH7`) once RefData reveals it, and aggregates orders into live price levels (one DBO stream for the symbol being viewed; `LimitOrderBook` snapshots are received only on rebuild and are ignored while DBO is live). It falls back to best bid/ask (one level per side, `full_depth = false`) only before the contract resolves or if Rithmic sends no levels. The DOM ladder in the Live tab is built from these levels; `/book` prices carry up to 6 decimals and `catalog.symbols` includes a per-symbol `decimals` hint.
- `live_connect` and `live_disconnect` are panel-only (used by the Live tab form); they are not exposed as agent tools. The form offers System/Gateway dropdowns from `catalog.systems`. The adapter uses session-only credentials and the user's unmodified R | API+ SDK. See [Live setup](RITHMIC.md).
- `describe_engine` includes a `live` object with the bridge URL and live tool names. No order placement or execution tool exists; the trading session logs in but no orders are sent.
- Delta note: a bar's `delta` is buy minus sell aggressor volume from real prints when `deltaKnown = 1`; elsewhere it is estimated from OHLCV (money-flow style) and flagged `deltaKnown = 0`. CVD in the UI is the running sum of `delta` over the loaded bars.

## Version 0.2 · Saved analysis and evaluations

- **validate_run** accepts id, optional capital in USD (default 50000), and detail (default false). It reads a saved ledger without creating a new strategy trial. Request detail for daily paths and stability tables. Keep the distinction between independently restarted periods and the full path. See [methodology](VALIDATION.md).
- **prop_plans** takes an empty object and returns eight editable profiles. Each contains a full rules object, primary sources and assumptions.
- **simulate_prop** requires the user to request an evaluation and enable agent runs. Submit id, the full rules object copied from a selected profile, start, end, horizon in calendar days, and rolling as a boolean. The selected dates must fall inside the saved trial. The default outcome page contains up to 100 rows. Use offset and limit for more. Only the first attempt includes a full trace. For details of any later attempt request its start date and rolling false. No new signals, live orders or provider connections are made.
- **show_ui** accepts prop and validation. Use read_run with show true to select a particular saved trial. Agent controls remain off by default.


---

📡 Signals: [free trading signals — daily picks](https://194-242-56-10.sslip.io/m/gh)
