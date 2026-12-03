param([string]$BuildDirectory)
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
    throw 'Cargo was not found. Install a Rust 2024-capable toolchain and add it to PATH.'
}
if ($BuildDirectory) { $env:CARGO_TARGET_DIR = [IO.Path]::GetFullPath($BuildDirectory) } else { $env:CARGO_TARGET_DIR = Join-Path $root 'target' }
function Invoke-QbitCargo {
    $previous = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try { & cargo @args } finally { $ErrorActionPreference = $previous }
    if ($LASTEXITCODE -ne 0) { throw "Cargo command failed with exit code $LASTEXITCODE" }
}
Push-Location -LiteralPath $root
try {
    Invoke-QbitCargo fmt --all '--' '--check'
    Invoke-QbitCargo test --workspace --locked
    Invoke-QbitCargo clippy --workspace --locked --all-targets '--' '-D' 'warnings'
    Invoke-QbitCargo build --release --locked
    Write-Output "Verified release build in $env:CARGO_TARGET_DIR\release"
} finally {
    Pop-Location
}
