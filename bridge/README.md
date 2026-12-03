# QBit Engine bridge

The default .NET 10 build supports the SPX heatmap independently of Rithmic. Build from the repository root before launching the Rust engine.

```powershell
dotnet build .\bridge\QBitEngineLive.csproj -c Release
```

The engine looks in `bridge\bin\Release\net10.0` when run from `target\release`. For a standalone install, copy the complete bridge build output into a `live` folder beside the Rust executable. Keep vendor SDK files private.

Open **Options** to request a session and an exposure bucket. The [options feed reference](../docs/OPTIONS-API.md) describes the protocol. If ES data is unavailable, the chart can use SPX spot. No external feed data is included with this project.

For live futures, follow [Rithmic setup](../docs/RITHMIC.md). Without that SDK, the Live view explains how to enable it and the bridge returns `options_only: true` in its status.

## Local service

The bridge listens on `127.0.0.1:38428`. Keep it private. The browser uses the Rust proxy. The bridge rejects browser-origin requests and requires `X-Qbit: local` and JSON on POST. These checks do not authenticate local processes.

```powershell
.\bridge\bin\Release\net10.0\QBitEngineLive.exe status
.\bridge\bin\Release\net10.0\QBitEngineLive.exe stop
```

The bridge can outlive the Rust process. Stop it before replacing files or changing SDK settings. The default log directory is `%LOCALAPPDATA%\QBitEnginePublic`. Treat all diagnostics as private.
