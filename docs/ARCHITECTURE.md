# Architecture

```mermaid
flowchart LR
    Demo["Synthetic sessions"] --> Data["Rust data loader"]
    CSV["Private CSV + SHA-256"] --> Data
    Data --> Engine["ORB simulation"]
    Engine --> Trials["Local trial register"]
    Trials --> Review["Validation and evaluation"]
    UI["Browser workspace"] --> Rust["Rust server"]
    AI["CLI, MCP and HTTP clients"] --> Rust
    Rust --> Data
    Rust --> Engine
    Rust --> Review
    Rust --> Bridge[".NET bridge"]
    Bridge --> SPX["SPX exposure feed"]
    Bridge -. optional SDK .-> Paper["Rithmic Paper"]
```

| Source | Responsibility |
| --- | --- |
| `src/main.rs`, `ui/` | Local server on port 38427 and embedded web assets. Rebuild Rust after editing the UI. |
| `src/data.rs` | Dataset checks, CSV parsing, New York sessions, tick checks and previews. |
| `src/engine.rs` | ORB settings, schedule, fills, costs and statistics. |
| `src/agent.rs` | Permissions, CLI, HTTP, MCP, raw previews and report storage. |
| `src/validation.rs` | Risk, uncertainty and stability of saved results. |
| `src/prop.rs`, `plans.json` | Evaluation scenarios using saved fills. |
| `src/live.rs` | Starts the bridge when available and proxies live and options reads. |
| `bridge/HttpApi.cs`, `bridge/Program.cs` | Loopback service on port 38428 and process controls. |
| `bridge/OptionsFeed.cs`, `bridge/MsgPack.cs` | Exposure manifests, chunk checks, decoding and caching. |
| `bridge/OptionsOnly.cs` | Default build with SPX support. |
| `bridge/FeedClient.cs`, `bridge/Market.cs` | Optional SDK session, replay, aggregation and depth. |
| `bridge/ServerParams.cs`, `bridge/SymbolCatalog.cs` | Private connection file parsing and instrument metadata. |
| `src/tests.rs`, `tools/test_samples.py` | Regression tests using generated data. |

The browser sends UI actions to `/panel`. Trusted local clients call `/tools`. Both routes use `App::invoke`. The browser controls agent runs and access to dates from 2023. Each saved trial carries its resolved configuration, engine version and dataset digest. A missing summary leaves a visible incomplete attempt.

When adding a strategy, define its timing and uncertainty rules in Rust. Cover missing bars, same-bar ambiguity, gaps, costs, date boundaries and access checks with synthetic tests. Keep historical reports readable and update the tool schemas and docs together.


---

📡 Signals: [free trading signals — daily picks](https://194-242-56-10.sslip.io/m/gh)
