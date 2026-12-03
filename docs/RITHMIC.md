# Optional Rithmic Paper adapter

The live futures adapter reads quotes, trades, depth, and recent bars. Order placement is outside its scope. The default bridge and SPX chart work without this adapter.

Obtain the Windows .NET [R | API+ development kit](https://www.rithmic.com/products/api-suite/), connection parameters and approved application details from your provider. You need a permitted paper account with the relevant data entitlements. Contact the provider for access, conformance, or device issues.

## Configure a private build

Place the unmodified vendor files in a folder outside this checkout. Use the structure below, with the native dependencies supplied for your SDK version.

```text
D:\sdk\rithmic\
  rapiplus\rapiplus.dll
  native\...
  rithmic_servers\..._connection_params.txt
```

Stop any previous bridge. Set these values in PowerShell, replacing each example with your own provider-approved details.

```powershell
$env:QBIT_RITHMIC_SDK = 'D:\sdk\rithmic'
$env:QBIT_RITHMIC_APP_NAME = '<your approved application name>'
$env:QBIT_RITHMIC_APP_VERSION = '<your approved application version>'
dotnet build .\bridge\QBitEngineLive.csproj -c Release
.\target\release\QBitEngine.exe
```

The bridge reads `MML_DOMAIN_NAME` from the chosen connection file. If the provider supplies it separately, set `QBIT_RITHMIC_DOMAIN` before starting the engine. Keep the official SDK and connection files unchanged. The program copies runtime dependencies to your local build output.

Choose **Live**, select the provider-supplied paper system and gateway, then enter your user ID and password. Credentials are session-only. The adapter does not create a credentials file. Disconnect and stop the bridge to end the session. Protect local SDK logs and do not post them with issues.

## What to expect

- The 56-symbol catalog describes supported instruments. Account permissions determine availability. NQ and ES are initial subscriptions. Other symbols activate on demand, up to eight active.
- Candles use 15-second, 1-minute and 5-minute intervals. Recent history depends on provider replay limits. Live data does not replace the CSV used by the backtester.
- The bridge uses order-by-order depth when available. A best bid and ask alone are not full depth.
- For an SPX-only build, unset `QBIT_RITHMIC_SDK`, clean the output, and rebuild the bridge. Never redistribute a local SDK-enabled build without appropriate rights.
