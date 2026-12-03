[CmdletBinding()]
param(
    [Parameter(Position=0)][string]$Tool = 'connect',
    [Parameter(Position=1)][string]$Json = '{}',
    [string]$JsonFile
)
$ErrorActionPreference = 'Stop'
$base = 'http://127.0.0.1:38427'
$installed = Join-Path $PSScriptRoot 'target\release\QBitEngine.exe'
if (!(Test-Path -LiteralPath $installed)) { $installed = Join-Path $PSScriptRoot 'QBitEngine.exe' }

function Test-QbitListener {
    $tcp = New-Object Net.Sockets.TcpClient
    try {
        $tcp.Connect('127.0.0.1',38427)
        return $true
    } catch [Net.Sockets.SocketException] {
        return $false
    } finally {
        $tcp.Dispose()
    }
}

function Invoke-QbitRequest([string] $Name,[string] $Payload) {
    if ($Payload.TrimStart() -notmatch '^\{') { throw 'Expected a JSON object.' }
    $null = ConvertFrom-Json -InputObject $Payload
    $body = '{"name":' + (ConvertTo-Json -InputObject $Name -Compress) + ',"arguments":' + $Payload + '}'
    $bytes = [Text.Encoding]::UTF8.GetBytes($body)
    if ($bytes.Length -gt 16384) { throw 'Request exceeds the engine limit of 16384 bytes.' }
    $reply = Invoke-RestMethod -Uri "$base/tools" -Method Post -Headers @{'X-Qbit'='local'} -ContentType 'application/json' -Body $bytes -TimeoutSec 90 -MaximumRedirection 0
    if ($reply.error) { throw $reply.error }
    if ($reply.PSObject.Properties.Name -notcontains 'result') { throw 'Unexpected response from the local server.' }
    return $reply
}

if ($Tool -in @('connect','open')) {
    if ($JsonFile -or $Json -ne '{}') { throw 'Use connect or open without extra arguments.' }
    if (-not (Test-QbitListener)) {
        if (-not (Test-Path -LiteralPath $installed -PathType Leaf)) { throw "Installed engine missing at $installed" }
        $server = Start-Process -FilePath $installed -WorkingDirectory (Split-Path -Parent $installed) -ArgumentList 'serve' -WindowStyle Hidden -PassThru
        $timer = [Diagnostics.Stopwatch]::StartNew()
        while (-not (Test-QbitListener)) {
            if ($server.HasExited -or $timer.Elapsed.TotalSeconds -gt 20) { throw 'QBit Engine did not start. Check the shortcut and the NQ data path.' }
            Start-Sleep -Milliseconds 250
        }
    }
    $info = (Invoke-QbitRequest 'describe_engine' '{}').result
    if ($info.ui -ne "$base/" -or -not $info.version -or $info.tools.name -notcontains 'describe_engine') { throw 'Could not verify the local QBit Engine.' }
    $manifest = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'Cargo.toml') -Raw
    $version = [regex]::Match($manifest,'(?m)^version\s*=\s*"([^"]+)"').Groups[1].Value
    $baseline = @(Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'TOOL_MAP.json') | ConvertFrom-Json)
    $summary = [ordered]@{
        connected = $true
        ui = $info.ui
        running_version = $info.version
        source_version = $version
        version_matches = ($version -eq $info.version)
        tool_count = $info.tools.Count
        tools = @($info.tools.name)
        tool_names_match = ($null -eq (Compare-Object -ReferenceObject $baseline.name -DifferenceObject $info.tools.name))
        instrument = $info.dataset.instrument
        bars = $info.dataset.rows
        first_date = $info.dataset.first
        last_date = $info.dataset.last
        synthetic = $info.dataset.synthetic
        dataset_sha256 = $info.dataset.sha256
        original_dataset = ($info.dataset.sha256 -eq 'c4bacf22de0458445272431adee5b902f966af4be20ca81cd3f3a94abee2840c')
        agent_runs = $info.access.allow
        reserved_dates = $info.access.reserve
        reserve_previously_opened = $info.access.exposed
    }
    ConvertTo-Json -InputObject $summary -Depth 10
    if ($Tool -eq 'open') { Start-Process "$base/" }
    return
}

if ($JsonFile) {
    if ($PSBoundParameters.ContainsKey('Json')) { throw 'Use either inline JSON or -JsonFile.' }
    $Json = Get-Content -LiteralPath $JsonFile -Encoding UTF8 -Raw
}
if (-not (Test-QbitListener)) { throw 'Start the local engine with .\qbit.ps1 connect first.' }
$reply = Invoke-QbitRequest $Tool $Json
ConvertTo-Json -InputObject $reply.result -Depth 90 -Compress
