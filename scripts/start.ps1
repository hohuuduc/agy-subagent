#Requires -Version 5.1
$ErrorActionPreference = 'Stop'
$runtime = Join-Path $env:LOCALAPPDATA 'AgySubagent\runtime'
$entry = (Get-Item -LiteralPath (Join-Path $runtime 'src\agy-live\server.cjs')).FullName
$node = (Get-Command node.exe).Source
$conhost = (Get-Command conhost.exe).Source
$name = 'AGY Subagent 8787'
$user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$legacyArgs = '"' + $entry + '"'
$action = New-ScheduledTaskAction -Execute $conhost -Argument ('--headless "' + $node + '" "' + $entry + '"') -WorkingDirectory $runtime
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
$existing = Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
if ($existing -and $existing.Actions.Arguments -ne $action.Arguments -and $existing.Actions.Arguments -ne $legacyArgs) { throw 'Task name in use' }
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description 'Local AGY MCP, API and Monitor at 127.0.0.1:8787' -Force | Out-Null
Start-ScheduledTask -TaskName $name
$health = $null
for ($i = 0; $i -lt 12; $i++) {
    Start-Sleep -Milliseconds 500
    try {
        $health = Invoke-RestMethod -Uri 'http://127.0.0.1:8787/health'
        break
    } catch {}
}
if (!$health) { throw 'AGY server did not become ready on 127.0.0.1:8787' }
Get-ScheduledTask -TaskName $name | Select-Object TaskName, State
$health
