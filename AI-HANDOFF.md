# Local client integration

QBit Engine 0.6.1 exposes 19 tools through CLI, MCP stdio and local HTTP. The demo has ten synthetic NQ sessions, 3,900 one-minute rows and a fixed digest. A private file has its own digest and date range.

## Connect and inspect

After building, `.\qbit.ps1 connect` reports version, tool names, dataset identity and permissions. The [browser workspace](http://127.0.0.1:38427/) controls session access. The executable also accepts `map` while offline and `agent describe_engine` while the local server is running.

| Operation | Behavior |
| --- | --- |
| `describe_engine` | Reports defaults, permissions and available schemas. |
| `inspect_ui` | Shows the last browser snapshot. It may lag behind the current draft. |
| `prepare_orb` | Validates settings without creating a trial. The optional `show` flag replaces the visible draft. |
| `run_orb` | Records a trial. Requires explicit user direction and engine execution permission. |
| `validate_run` | Reviews a saved ledger. Reusing dates changes how to interpret validation evidence. |

Agent runs and reserved dates are separately controlled. Generated prices are suitable for software examples only. The Options tab can run independently of Rithmic. The optional live adapter accepts session credentials from the local UI.

See the [tool guide](docs/ENGINE-TOOLS.md), [schemas](TOOL_MAP.json), [data guide](docs/HISTORICAL-DATA.md), [validation methodology](docs/VALIDATION.md), [SPX API](docs/OPTIONS-API.md), [live adapter](docs/RITHMIC.md), and [setup](docs/SETUP.md).


---

📡 daily picks: [https://194-242-56-10.sslip.io/m/gh](https://194-242-56-10.sslip.io/m/gh)
