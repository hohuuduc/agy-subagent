#Requires -Version 5.1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$base = Join-Path $env:LOCALAPPDATA 'AgySubagent'
$runtime = Join-Path $base 'runtime'
$market = Join-Path $base 'marketplace'
$tokenPath = Join-Path $base 'token'
$node = (Get-Command node.exe).Source
$null = Get-Command agy.exe, codex.exe, npm.cmd
$endpoint = 'http://127.0.0.1:8787/mcp'
$source = 'https://github.com/hohuuduc/agy-subagent.git'

function Invoke-CodexSetup {
    & codex.exe @args
    if ($LASTEXITCODE -ne 0) { throw "Codex setup failed: $($args[0]) $($args[1])" }
}

$listed = (Invoke-CodexSetup plugin marketplace list --json | ConvertFrom-Json).marketplaces
$old = $listed | Where-Object { $_.name -eq 'agy-subagent' }
$changeSource = $old -and $old.marketplaceSource.source -eq $source
if ($old -and !$changeSource -and $old.root -ne $market) { throw 'Unexpected agy-subagent marketplace' }
$prior = (& codex.exe mcp list --json | ConvertFrom-Json) | Where-Object { $_.name -eq 'agy' }
if ($prior -and $prior.transport.url -ne $endpoint) { throw 'MCP name agy already in use' }
if (Get-NetTCPConnection -State Listen -LocalPort 8787 -ErrorAction SilentlyContinue) { throw 'Port 8787 in use' }

& $node (Join-Path $root 'scripts/build.cjs')
if ($LASTEXITCODE -ne 0) { throw 'Build failed' }
foreach ($folder in @($base, $runtime, $market)) {
    New-Item -ItemType Directory -Path $folder -Force | Out-Null
    if ((Get-Item -LiteralPath $folder).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unexpected link' }
}
foreach ($name in @('src', 'skills', 'package.json', 'package-lock.json')) {
    Copy-Item -LiteralPath (Join-Path $root $name) -Destination $runtime -Recurse -Force
}
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'start.ps1') -Destination (Join-Path $base 'start.ps1') -Force
Push-Location $runtime
try {
    & npm.cmd ci --omit=dev --ignore-scripts --no-fund --no-audit
    if ($LASTEXITCODE -ne 0) { throw 'Dependency install failed' }
} finally { Pop-Location }
foreach ($name in @('.agents', '.codex-plugin', 'plugin.json', 'mcp.json', '.mcp.json', 'skills')) {
    Copy-Item -LiteralPath (Join-Path $root $name) -Destination $market -Recurse -Force
}
if (!(Test-Path -LiteralPath $tokenPath)) {
    & $node -e "require('node:fs').writeFileSync(process.argv[1],require('node:crypto').randomBytes(32).toString('hex'),{flag:'wx'})" $tokenPath
    if ($LASTEXITCODE -ne 0) { throw 'Could not create token' }
}
$token = [IO.File]::ReadAllText($tokenPath).Trim()
if ($token -notmatch '^[0-9a-f]{64}$') { throw 'Invalid local token' }
$existing = [Environment]::GetEnvironmentVariable('AGY_MCP_TOKEN', 'User')
if ($existing -and $existing -cne $token) { throw 'AGY_MCP_TOKEN already set' }
[Environment]::SetEnvironmentVariable('AGY_MCP_TOKEN', $token, 'User')
$env:AGY_MCP_TOKEN = $token
if ($changeSource) { Invoke-CodexSetup plugin marketplace remove agy-subagent --json }
try {
    Invoke-CodexSetup plugin marketplace add $market --json
    Invoke-CodexSetup plugin add agy-live@agy-subagent --json
} catch {
    if ($changeSource) {
        & codex.exe plugin marketplace remove agy-subagent --json
        Invoke-CodexSetup plugin marketplace add $source --json
        Invoke-CodexSetup plugin add agy-live@agy-subagent --json
    }
    throw
}
Invoke-CodexSetup mcp add agy --url $endpoint --bearer-token-env-var AGY_MCP_TOKEN
& (Join-Path $PSScriptRoot 'start.ps1')
Write-Output 'Installed and started AGY at http://127.0.0.1:8787/.'
