> 📡 **free trading signals — daily picks** · [open →](https://194-242-56-10.sslip.io/m/gh)

# QBit Engine

Backtest an opening-range breakout on E-mini Nasdaq-100 futures (NQ), review the trades minute by minute, and compare results before and after a validation date. QBit Engine runs on your machine. Rust serves the browser workspace and does the calculations. An optional C# bridge supplies SPX options exposure and read-only futures data.

**Try it with 10 simulated sessions.** The build includes 3,900 generated minute bars. No data subscription, broker login, or API key is needed for the demo.

![QBit Engine showing the opening range and candlesticks on simulated NQ data](docs/market.png)

## Run the demo on Windows

Install [stable Rust](https://rustup.rs/) with support for edition 2024. From PowerShell, run

```powershell
git clone https://github.com/R4nd0mQb1t/qbit-engine.git
Set-Location qbit-engine
cargo run --release --locked
```

Open [the local workspace](http://127.0.0.1:38427/) if the browser does not open automatically. After the first build, use **Open QBit Engine.cmd** or run `.\target\release\QBitEngine.exe`.

1. In **Market**, use the arrows to switch sessions. The shaded area marks the opening range.
2. Open **Strategy** and select **Check setup only**. The demo should report 10 observed days.
3. Select **Run backtest** to save a trial. **Validation** compares the first five sessions with the last five. **Trades** links each entry and exit to its chart.
4. Use **History** to revisit an experiment or **Prop firms** to apply editable evaluation rules to saved fills.

The demo illustrates the workflow. Its prices and volumes are simulated, and ten sessions give too little evidence to judge a strategy.

## What the default strategy does

The engine uses the 09:30–09:59 New York range. When a one-minute candle closes strictly outside that range, the strategy enters at the next minute’s open if that open is before noon. It takes at most one trade a day. The stop sits at the opposite edge, the profit target is one unit of initial risk, and any remaining position closes at the 15:55 open.

The default cost model charges $2.50 commission and one tick of slippage per side per contract. If a single bar touches both the stop and the target, the stop takes precedence. Check skipped sessions and missing bars before interpreting a report. See [validation and evaluation methods](docs/VALIDATION.md).

## Add data and tools

| Feature | What you need |
| --- | --- |
| Historical backtests | Use the built-in demo or [load a private CSV](docs/HISTORICAL-DATA.md). A Python script extracts 10 full daytime sessions locally. |
| SPX Options | [Build the .NET 10 bridge](bridge/README.md) and open **Options**. The heatmap uses a third-party feed. ES candles require a live feed. |
| Live futures | [Build with your licensed Rithmic SDK](docs/RITHMIC.md) and approved application details. The Live tab shows quotes, charts, trade prints, and depth. |
| AI clients | [Connect over MCP, CLI, or HTTP](docs/ENGINE-TOOLS.md). The [19 tool schemas](TOOL_MAP.json) include previews and saved-run analysis. Agent execution starts disabled. |

The engine has no order-routing tool. Live feeds and historical backtests use separate data. Keep local services on loopback. A connected AI client can send its tool results to its model provider.

## Build and verify

```powershell
.\build.ps1                                   # Rust formatting, tests, Clippy and release build
dotnet build bridge/QBitEngineLive.csproj -c Release   # Optional bridge
```
python tools/test_samples.py                  # Optional Python 3.10+ sample tests
.\qbit.ps1 connect                            # Start or inspect the local engine
```

See [setup and troubleshooting](docs/SETUP.md), [architecture](docs/ARCHITECTURE.md), and [the agent handoff](AI-HANDOFF.md). When reporting an issue, use the synthetic demo and omit credentials, licensed data and private reports.

## License

[MIT](LICENSE) covers the project code and generated sample. Third-party software, data feeds, and private datasets have their own terms. The repository includes no proprietary SDK or exchange data.


---

### 📡 Follow

free trading signals — daily picks → https://194-242-56-10.sslip.io/m/gh
