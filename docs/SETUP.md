# Windows setup and troubleshooting

Use 64-bit Windows, stable Rust with Cargo, and PowerShell. Install rustfmt and Clippy for `build.ps1`. An MSVC toolchain may also need Visual Studio C++ Build Tools. The .NET 10 SDK is optional for the bridge. Python 3.10+ is optional for working with samples.

From the checkout, run `.\build.ps1` and then `.\qbit.ps1 connect`. The helper expects `target\release\QBitEngine.exe` and falls back to an executable beside the script. Use `.\qbit.ps1 open` for the browser. If script execution is restricted, use `cargo run --release --locked` instead.

| Symptom | Check |
| --- | --- |
| The workspace is unavailable | Open http://127.0.0.1:38427/ and check the Rust console. Keep the engine open. |
| A different build answers | Close the previous public engine through **Agent access**. Compare the running version and tool map with `.\qbit.ps1 connect`. |
| The demo fails a checksum | The CSV must use LF endings. Restore the tracked sample, clear private data environment settings, and rebuild. |
| Private data fails to load | Check the [CSV contract](HISTORICAL-DATA.md), digest, and file path. Restart after changing environment settings. |
| The heatmap is unavailable | Check the [bridge build](../bridge/README.md), its status and third-party network availability. |
| The Live tab requests an SDK | Follow the [Rithmic guide](RITHMIC.md). A default bridge provides the Options view only. |
| An agent cannot run | Execution is disabled by default. Review the connected client and research plan before enabling session permissions. |

The public build uses ports 38427 and 38428. It can run alongside an earlier desktop build using a different pair of ports. It keeps its reports beside the executable under `runs`. Back up that folder before cleaning the build directory.


---

📡 free trading signals — daily picks → [https://194-242-56-10.sslip.io/m/gh](https://194-242-56-10.sslip.io/m/gh)
