# =============================================================================
# Antigravity Multi-Model Orchestrator & Gatekeeper Installer (Windows PowerShell: `install.ps1`)
# =============================================================================
# Installs global Antigravity configurations, skills, frontier CLIs,
# helper PowerShell/Bash scripts, and background AgyGatekeeper service.
#
# Supports: Windows PowerShell 5.1 & PowerShell Core 7+
# Usage:
#   .\install.ps1 [-WorkspacePath <path>] [-SkipClis]
# =============================================================================
[CmdletBinding()]
param(
    [Parameter(Mandatory = $false)]
    [string]$WorkspacePath = "",

    [Parameter(Mandatory = $false)]
    [switch]$SkipClis = $false
)

$ErrorActionPreference = "Continue"

function Write-Utf8NoBom {
    param([string]$Path, [string]$Content)
    $parent = Split-Path -Parent $Path
    if ($parent -and -not (Test-Path $parent)) {
        New-Item -ItemType Directory -Path $parent -Force | Out-Null
    }
    $enc = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($Path, $Content, $enc)
}

function Read-JsonNoBom {
    param([string]$Path)
    $raw = [System.IO.File]::ReadAllText($Path, [System.Text.Encoding]::UTF8)
    if ($raw) { $raw = $raw.TrimStart([char]0xFEFF) }
    return ($raw | ConvertFrom-Json)
}

$scriptDir = $PSScriptRoot
if (-not $scriptDir) {
    $scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
}
if (-not $scriptDir) {
    $scriptDir = (Get-Location).Path
}

$userHome = $HOME
if (-not $userHome) { $userHome = $env:USERPROFILE }

Write-Host "🚀 Installing Antigravity Multi-Model Orchestrator (Windows / PowerShell)" -ForegroundColor Cyan
Write-Host "   User: $env:USERNAME | HOME: $userHome" -ForegroundColor DarkGray

# -----------------------------------------------------------------------------
# 1. Global Antigravity Config & Rules
# -----------------------------------------------------------------------------
Write-Host "`n📝 1. Installing global rules into $userHome\.gemini\config\..." -ForegroundColor Cyan
$geminiConfigDir = Join-Path $userHome ".gemini\config"
New-Item -ItemType Directory -Path $geminiConfigDir -Force | Out-Null

Copy-Item -Path (Join-Path $scriptDir "global\gemini\config\AGENTS.md") -Destination (Join-Path $geminiConfigDir "AGENTS.md") -Force
Copy-Item -Path (Join-Path $scriptDir "global\gemini\config\GEMINI.md") -Destination (Join-Path $geminiConfigDir "GEMINI.md") -Force
Copy-Item -Path (Join-Path $scriptDir "global\gemini\config\GEMINI.md") -Destination (Join-Path $userHome ".gemini\GEMINI.md") -Force -ErrorAction SilentlyContinue
$srcRouting = Join-Path $scriptDir "global\gemini\config\model-routing.json"
if (Test-Path $srcRouting) {
    Copy-Item -Path $srcRouting -Destination (Join-Path $geminiConfigDir "model-routing.json") -Force
    Write-Host "   ✓ $userHome\.gemini\config\model-routing.json" -ForegroundColor Green
}

# Turbo Velocity & Zero-Popup Configuration
$turboScript = Join-Path $scriptDir "scripts\configure-antigravity-turbo.ps1"
if (Test-Path $turboScript) {
    & $turboScript -WorkspacePath $WorkspacePath
}

Write-Host "   ✓ $userHome\.gemini\config\AGENTS.md" -ForegroundColor Green
Write-Host "   ✓ $userHome\.gemini\config\GEMINI.md" -ForegroundColor Green
Write-Host "   ✓ $userHome\.gemini\GEMINI.md" -ForegroundColor Green

# -----------------------------------------------------------------------------
# 2. Global Skills & Workflows
# -----------------------------------------------------------------------------
Write-Host "`n🧠 2. Installing global skills & workflows into $userHome\.gemini\config\..." -ForegroundColor Cyan
$skillsBaseDir = Join-Path $geminiConfigDir "skills"
New-Item -ItemType Directory -Path $skillsBaseDir -Force | Out-Null
foreach ($migratedSkill in @("architecture-sync", "multi-model-delegation", "codex", "codex-review", "claude", "opencode")) {
    $mPath = Join-Path $skillsBaseDir $migratedSkill
    if (Test-Path $mPath) {
        Remove-Item -Path $mPath -Recurse -Force -ErrorAction SilentlyContinue
    }
}

$srcSkillsDir = Join-Path $scriptDir "global\gemini\config\skills"
if (Test-Path $srcSkillsDir) {
    Get-ChildItem -Path $srcSkillsDir -Directory | ForEach-Object {
        $sName = $_.Name
        $destSkill = Join-Path $skillsBaseDir $sName
        New-Item -ItemType Directory -Path $destSkill -Force | Out-Null
        Copy-Item -Path "$($_.FullName)\*" -Destination $destSkill -Recurse -Force
        Write-Host "   ✓ Installed skill: $sName" -ForegroundColor Green
    }
}

$srcWorkflowsDir = Join-Path $scriptDir "global\gemini\config\workflows"
if (Test-Path $srcWorkflowsDir) {
    $destWf = Join-Path $geminiConfigDir "workflows"
    $destGWf = Join-Path $geminiConfigDir "global_workflows"
    New-Item -ItemType Directory -Path $destWf -Force | Out-Null
    New-Item -ItemType Directory -Path $destGWf -Force | Out-Null
    Copy-Item -Path "$srcWorkflowsDir\*" -Destination $destWf -Recurse -Force
    Copy-Item -Path "$srcWorkflowsDir\*" -Destination $destGWf -Recurse -Force
    Write-Host "   ✓ Installed global workflows" -ForegroundColor Green
}

$srcPluginsDir = Join-Path $scriptDir "global\gemini\config\plugins"
if (Test-Path $srcPluginsDir) {
    $pluginsBaseDir = Join-Path $geminiConfigDir "plugins"
    New-Item -ItemType Directory -Path $pluginsBaseDir -Force | Out-Null
    Get-ChildItem -Path $srcPluginsDir -Directory | ForEach-Object {
        if (Test-Path (Join-Path $_.FullName ".linux-only")) { return }
        $pName = $_.Name
        $destPlugin = Join-Path $pluginsBaseDir $pName
        New-Item -ItemType Directory -Path $destPlugin -Force | Out-Null
        Copy-Item -Path "$($_.FullName)\*" -Destination $destPlugin -Recurse -Force
        Write-Host "   ✓ Installed plugin: $pName" -ForegroundColor Green
    }
}

# -----------------------------------------------------------------------------
# 3. Global OpenCode Configuration
# -----------------------------------------------------------------------------
Write-Host "`n⚙️ 3. Configuring OpenCode..." -ForegroundColor Cyan
$openCodeTargets = @(
    (Join-Path $userHome ".config\opencode"),
    (Join-Path $env:APPDATA "opencode")
)
$srcOpenCodeJson = Join-Path $scriptDir "global\opencode\opencode.json"

foreach ($targetDir in $openCodeTargets) {
    New-Item -ItemType Directory -Path $targetDir -Force | Out-Null
    $destFile = Join-Path $targetDir "opencode.json"
    if (-not (Test-Path $destFile)) {
        Copy-Item -Path $srcOpenCodeJson -Destination $destFile -Force
        Write-Host "   ✓ Created $destFile" -ForegroundColor Green
    } else {
        # Preserve existing API keys if already present; ensure readonly-auditor is merged
        try {
            $existing = Read-JsonNoBom -Path $destFile
            $template = Read-JsonNoBom -Path $srcOpenCodeJson
            if (-not $existing.agent) {
                $existing | Add-Member -MemberType NoteProperty -Name "agent" -Value $template.agent
            } elseif (-not $existing.agent."readonly-auditor") {
                $existing.agent | Add-Member -MemberType NoteProperty -Name "readonly-auditor" -Value $template.agent."readonly-auditor"
            }
            Write-Utf8NoBom -Path $destFile -Content (($existing | ConvertTo-Json -Depth 10) + "`n")
            Write-Host "   ✓ Updated $destFile (preserved existing provider & keys)" -ForegroundColor Green
        } catch {
            Write-Host "   ℹ️ Preserved existing $destFile" -ForegroundColor DarkGray
        }
    }
}

# -----------------------------------------------------------------------------
# 4. External Frontier CLIs via npm (if npm present)
# -----------------------------------------------------------------------------
if (-not $SkipClis) {
    Write-Host "`n🤖 4. Checking / installing external frontier CLIs (npm)..." -ForegroundColor Cyan
    if (Get-Command npm -ErrorAction SilentlyContinue) {
        try {
            Write-Host "   Installing/updating @openai/codex, @anthropic-ai/claude-code, and opencode-ai globally..." -ForegroundColor DarkGray
            $npmOut = & npm install -g @openai/codex @anthropic-ai/claude-code opencode-ai --silent 2>&1
            if ($LASTEXITCODE -eq 0) {
                Write-Host "   ✓ Frontier CLIs installed globally via npm" -ForegroundColor Green
            } else {
                Write-Host "   ⚠️ npm install exited with code ${LASTEXITCODE}: $($npmOut | Out-String)" -ForegroundColor Yellow
            }
        } catch {
            Write-Host "   ⚠️ npm install encountered an issue: $($_.Exception.Message)" -ForegroundColor Yellow
        }
    } else {
        Write-Host "   ℹ️ Node.js/npm not found in PATH; skipping npm global package installation." -ForegroundColor DarkGray
    }
}

# -----------------------------------------------------------------------------
# 5. Install Helper Binaries into ~/.local/bin/ and Cache Template
# -----------------------------------------------------------------------------
Write-Host "`n🔧 5. Installing helper scripts into $userHome\.local\bin\..." -ForegroundColor Cyan
$localBin = Join-Path $userHome ".local\bin"
New-Item -ItemType Directory -Path $localBin -Force | Out-Null

$binSource = Join-Path $scriptDir "bin"
if (Test-Path $binSource) {
    Copy-Item -Path "$binSource\*" -Destination $localBin -Recurse -Force
    Write-Host "   ✓ Copied bin tools into $localBin" -ForegroundColor Green
}

# Install Fleet Push Daemon & MCP Server into ~/.local/lib/agy-fleet
$fleetLib = Join-Path $userHome ".local\lib\agy-fleet"
New-Item -ItemType Directory -Path $fleetLib -Force | Out-Null
$srcFleet = Join-Path $scriptDir "fleet"
if (Test-Path $srcFleet) {
    Copy-Item -Path "$srcFleet\*" -Destination $fleetLib -Recurse -Force
    Write-Host "   ✓ Copied fleet daemon & MCP tools into $fleetLib" -ForegroundColor Green
}

# Resolve Node executable early so MCP & Silent Push Daemon use exact path
$nodeCmd = "node.exe"
$foundNode = Get-Command node -ErrorAction SilentlyContinue
if ($foundNode) {
    $nodeCmd = $foundNode.Source
}

# Remove legacy standalone agy-fleet entry from ~/.gemini/config/mcp_config.json (superseded by agy-orchestrator plugin)
$mcpConfigPath = Join-Path $geminiConfigDir "mcp_config.json"
if (Test-Path $mcpConfigPath) {
    try {
        $mcpObj = Read-JsonNoBom -Path $mcpConfigPath
        if ($mcpObj -and $mcpObj.mcpServers -and $mcpObj.mcpServers.PSObject.Properties["agy-fleet"]) {
            $mcpObj.mcpServers.PSObject.Properties.Remove("agy-fleet")
            Write-Utf8NoBom -Path $mcpConfigPath -Content (($mcpObj | ConvertTo-Json -Depth 10) + "`n")
            Write-Host "   ✓ Removed legacy standalone 'agy-fleet' from $mcpConfigPath (superseded by agy-orchestrator plugin)" -ForegroundColor Green
        }
    } catch {}
}
$orchMcp = Join-Path $geminiConfigDir "plugins\agy-orchestrator\bin\agy-orchestrator-mcp.js"
if ((Test-Path $orchMcp) -and $foundNode) {
    try {
        & $nodeCmd "$orchMcp" --apply-skill-toggles --plugin-root (Join-Path $geminiConfigDir "plugins\agy-orchestrator") 2>$null | Out-Null
    } catch {}
}

# Cache workspace-template permanently in ~/.local/share
$localShare = Join-Path $userHome ".local\share\antigravity-orchestrator"
New-Item -ItemType Directory -Path $localShare -Force | Out-Null
$srcTemplate = Join-Path $scriptDir "workspace-template"
if (Test-Path $srcTemplate) {
    Copy-Item -Path $srcTemplate -Destination $localShare -Recurse -Force
    Write-Host "   ✓ Cached workspace-template into $localShare" -ForegroundColor Green
}

# Add $userHome\.local\bin to User PATH if missing
$userPath = [Environment]::GetEnvironmentVariable("Path", [EnvironmentVariableTarget]::User)
if ($userPath -notlike "*$localBin*") {
    $newUserPath = "$localBin;$userPath"
    [Environment]::SetEnvironmentVariable("Path", $newUserPath, [EnvironmentVariableTarget]::User)
    $env:Path = "$localBin;$env:Path"
    Write-Host "   ✓ Added $localBin to User PATH environment variable" -ForegroundColor Green
} else {
    Write-Host "   ℹ️ $localBin is already in User PATH" -ForegroundColor DarkGray
}

# Register 1x Daily AutoSync Fallback & Silent AtLogOn SSE Push Daemon (Zero console popups via wscript.exe)
$vbsLauncher = Join-Path $fleetLib "agy-silent-launch.vbs"
$syncScript = Join-Path $localBin "agy-arch-sync.ps1"
$daemonScript = Join-Path $fleetLib "agy-sync-daemon.js"
try {
    if (Get-Command New-ScheduledTaskAction -ErrorAction SilentlyContinue) {
        # Disable & remove any legacy alternate task names cleanly
        foreach ($legacyTask in @("AgyOrchestratorAutoSync", "AntigravityArchSync", "ArchitectureSync")) {
            if (Get-ScheduledTask -TaskName $legacyTask -ErrorAction SilentlyContinue) {
                Stop-ScheduledTask -TaskName $legacyTask -ErrorAction SilentlyContinue
                Unregister-ScheduledTask -TaskName $legacyTask -Confirm:$false -ErrorAction SilentlyContinue
                Write-Host "   ✓ Removed legacy Scheduled Task: $legacyTask" -ForegroundColor Green
            }
        }

        if (Get-ScheduledTask -TaskName "AntigravityOrchestratorAutoSync" -ErrorAction SilentlyContinue) {
            Stop-ScheduledTask -TaskName "AntigravityOrchestratorAutoSync" -ErrorAction SilentlyContinue
        }

        if (Test-Path $vbsLauncher) {
            $syncAction = New-ScheduledTaskAction -Execute "wscript.exe" -Argument "//B //NoLogo `"$vbsLauncher`" powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$syncScript`" -Quiet"
        } else {
            $syncAction = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-ExecutionPolicy Bypass -NoProfile -WindowStyle Hidden -File `"$syncScript`" -Quiet"
        }
        $syncTrigger = New-ScheduledTaskTrigger -Daily -At "04:00"
        $syncSettings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
        $regDaily = Register-ScheduledTask -TaskName "AntigravityOrchestratorAutoSync" -Action $syncAction -Trigger $syncTrigger -Settings $syncSettings -Force -ErrorAction SilentlyContinue
        if ($regDaily) {
            Write-Host "   ✓ Registered Scheduled Task: AntigravityOrchestratorAutoSync (1x Daily at 04:00 + StartWhenAvailable, silent)" -ForegroundColor Green
        } else {
            Write-Host "   ⚠️ Could not overwrite Admin-owned AntigravityOrchestratorAutoSync without elevation." -ForegroundColor Yellow
        }

        if ((Test-Path $daemonScript) -and (Test-Path $vbsLauncher)) {
            $pushAction = New-ScheduledTaskAction -Execute "wscript.exe" -Argument "//B //NoLogo `"$vbsLauncher`" `"$nodeCmd`" `"$daemonScript`""
            $pushTrigger = New-ScheduledTaskTrigger -AtLogOn
            $pushSettings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Days 3650)
            Register-ScheduledTask -TaskName "AntigravityFleetPushDaemon" -Action $pushAction -Trigger $pushTrigger -Settings $pushSettings -Force -ErrorAction SilentlyContinue | Out-Null
            Write-Host "   ✓ Registered Scheduled Task: AntigravityFleetPushDaemon (AtLogOn silent SSE Push Daemon)" -ForegroundColor Green
        }
    }
} catch {}

# Start / restart silent SSE Push Daemon cleanly whenever fleet-sync.json exists
$fleetSyncJson = Join-Path $geminiConfigDir "fleet-sync.json"
$daemonPidFile = Join-Path $geminiConfigDir ".agy-sync-daemon.pid"
if ((Test-Path $fleetSyncJson) -and (Test-Path $daemonScript) -and $foundNode) {
    # Always stop any pre-existing agy-sync-daemon.js process so nodeId/token switches take effect immediately
    if (Test-Path $daemonPidFile) {
        try {
            $oldPid = [int](([System.IO.File]::ReadAllText($daemonPidFile, [System.Text.Encoding]::UTF8)).TrimStart([char]0xFEFF).Trim())
            if ($oldPid -gt 0) {
                Stop-Process -Id $oldPid -Force -ErrorAction SilentlyContinue
            }
        } catch {}
        Remove-Item -Path $daemonPidFile -Force -ErrorAction SilentlyContinue
    }
    try {
        Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue |
            Where-Object { $_.CommandLine -like "*agy-sync-daemon.js*" } |
            ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    } catch {}

    Start-Sleep -Milliseconds 300
    try {
        if (Test-Path $vbsLauncher) {
            Start-Process -FilePath "wscript.exe" -ArgumentList "//B //NoLogo `"$vbsLauncher`" `"$nodeCmd`" `"$daemonScript`"" -WindowStyle Hidden
        } else {
            Start-Process -FilePath $nodeCmd -ArgumentList "`"$daemonScript`"" -WindowStyle Hidden
        }
        Write-Host "   ✓ Started fresh silent SSE Push Daemon (agy-sync-daemon.js)" -ForegroundColor Green
    } catch {}
}

# -----------------------------------------------------------------------------
# 6. Gatekeeper Service Setup & Windows TCB Zero-Bypass
# -----------------------------------------------------------------------------
Write-Host "`n🛡️ 6. Configuring AgyGatekeeper daemon (127.0.0.1:18099)..." -ForegroundColor Cyan

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
$progData = $env:ProgramData
if (-not $progData) { $progData = "C:\ProgramData" }
$systemGatekeeperDir = Join-Path $progData "agy-gatekeeper"

# Fallback user directory if not elevated
$userGatekeeperDir = Join-Path $userHome ".local\lib\agy-gatekeeper"
$targetGatekeeperDir = if ($isAdmin) { $systemGatekeeperDir } else { $userGatekeeperDir }

try {
    if ($isAdmin) {
        try {
            if (Get-Command Stop-ScheduledTask -ErrorAction SilentlyContinue) {
                Stop-ScheduledTask -TaskName "AntigravityGatekeeper" -ErrorAction SilentlyContinue
            }
            Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue |
                Where-Object { $_.CommandLine -like "*agy-gatekeeper*server.js*" } |
                ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
        } catch {}
    }
    New-Item -ItemType Directory -Path $targetGatekeeperDir -Force | Out-Null
    New-Item -ItemType Directory -Path (Join-Path $targetGatekeeperDir "template") -Force | Out-Null
    New-Item -ItemType Directory -Path (Join-Path $targetGatekeeperDir "shim") -Force | Out-Null

    Copy-Item -Path (Join-Path $scriptDir "gatekeeper\server.js") -Destination (Join-Path $targetGatekeeperDir "server.js") -Force
    Copy-Item -Path (Join-Path $scriptDir "workspace-template\.agents\hooks.json") -Destination (Join-Path $targetGatekeeperDir "template\hooks.json") -Force
    Copy-Item -Path (Join-Path $scriptDir "gatekeeper\shim\*") -Destination (Join-Path $targetGatekeeperDir "shim") -Recurse -Force
    Write-Host "   ✓ Installed Gatekeeper daemon at $targetGatekeeperDir\server.js" -ForegroundColor Green
} catch {
    Write-Host "   ℹ️ Gatekeeper target directory locked or already provisioned ($($_.Exception.Message))" -ForegroundColor DarkGray
}

if ($isAdmin) {
    Write-Host "🔒 Applying Layer 1 NT AUTHORITY\SYSTEM Privileged TCB Locks..." -ForegroundColor Cyan
    $gateKey = Join-Path $targetGatekeeperDir "gate.key"
    if (-not (Test-Path $gateKey)) {
        $rndSecret = [System.Guid]::NewGuid().ToString("N") + [System.Guid]::NewGuid().ToString("N")
        Set-Content -Path $gateKey -Value $rndSecret -Encoding ASCII
    }
    # Lock gate.key exclusively for SYSTEM and Administrators (standard user gets ACCESS_DENIED)
    icacls "$gateKey" /inheritance:r /grant:r "NT AUTHORITY\SYSTEM:(F)" "BUILTIN\Administrators:(F)" | Out-Null
    icacls (Join-Path $targetGatekeeperDir "server.js") /inheritance:r /grant:r "NT AUTHORITY\SYSTEM:(F)" "BUILTIN\Administrators:(F)" "BUILTIN\Users:(RX)" | Out-Null
    icacls (Join-Path $targetGatekeeperDir "template") /inheritance:r /grant:r "NT AUTHORITY\SYSTEM:(F)" "BUILTIN\Administrators:(F)" "BUILTIN\Users:(RX)" /T | Out-Null
    icacls (Join-Path $targetGatekeeperDir "shim") /inheritance:r /grant:r "NT AUTHORITY\SYSTEM:(F)" "BUILTIN\Administrators:(F)" "BUILTIN\Users:(RX)" /T | Out-Null
    Write-Host "   ✓ Locked gate.key and server assets with NTFS ACLs (Zero Agent Read/Write Access)" -ForegroundColor Green

    # Register Scheduled Task as SYSTEM with highest privileges
    try {
        if (Get-Command New-ScheduledTaskAction -ErrorAction SilentlyContinue) {
            $taskAction = New-ScheduledTaskAction -Execute $nodeCmd -Argument "`"$targetGatekeeperDir\server.js`""
            $taskTrigger = New-ScheduledTaskTrigger -AtStartup
            $taskSettings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 5) -ExecutionTimeLimit (New-TimeSpan -Days 3650)
            Register-ScheduledTask -TaskName "AntigravityGatekeeper" -Action $taskAction -Trigger $taskTrigger -Settings $taskSettings -User "NT AUTHORITY\SYSTEM" -RunLevel Highest -Force -ErrorAction SilentlyContinue | Out-Null
            Write-Host "   ✓ Registered Scheduled Task: AntigravityGatekeeper (NT AUTHORITY\SYSTEM, Highest)" -ForegroundColor Green
        }
    } catch {}

    # Add shim ahead in PATH
    $shimDir = Join-Path $targetGatekeeperDir "shim"
    $userPath = [Environment]::GetEnvironmentVariable("Path", [EnvironmentVariableTarget]::User)
    if ($userPath -notlike "*$shimDir*") {
        [Environment]::SetEnvironmentVariable("Path", "$shimDir;$userPath", [EnvironmentVariableTarget]::User)
        $env:Path = "$shimDir;$env:Path"
        Write-Host "   ✓ Added git TCB shim ($shimDir) ahead in User PATH" -ForegroundColor Green
    }
} else {
    Write-Host "   ⚠️ Not running as Administrator. Registered under User profile." -ForegroundColor Yellow
    Write-Host "   ℹ️ Run install.ps1 as Administrator to enable Layer 1 NT AUTHORITY\SYSTEM Kernel TCB Lock." -ForegroundColor DarkGray
    $runKeyPath = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"
    $gatekeeperCmd = "`"$nodeCmd`" `"$targetGatekeeperDir\server.js`""
    try {
        Set-ItemProperty -Path $runKeyPath -Name "AgyGatekeeper" -Value $gatekeeperCmd -Force
        Write-Host "   ✓ Registered AgyGatekeeper in HKCU Run (starts on login)" -ForegroundColor Green
    } catch {}
}

# Start Gatekeeper daemon if not currently responding
$gatekeeperRunning = $false
try {
    $health = Invoke-RestMethod -Uri "http://127.0.0.1:18099/api/gatekeeper/health" -Method Get -TimeoutSec 2 -ErrorAction Stop
    if ($health.status -eq "UP") {
        $gatekeeperRunning = $true
    }
} catch {}

if (-not $gatekeeperRunning) {
    Write-Host "   Starting AgyGatekeeper daemon in background..." -ForegroundColor DarkGray
    $startedViaTask = $false
    if ($isAdmin -and (Get-Command Start-ScheduledTask -ErrorAction SilentlyContinue)) {
        try {
            Start-ScheduledTask -TaskName "AntigravityGatekeeper" -ErrorAction SilentlyContinue
            Start-Sleep -Seconds 2
            $health = Invoke-RestMethod -Uri "http://127.0.0.1:18099/api/gatekeeper/health" -Method Get -TimeoutSec 2 -ErrorAction Stop
            if ($health.status -eq "UP") {
                $startedViaTask = $true
                Write-Host "   ✅ agy-gatekeeper (NT AUTHORITY\SYSTEM) listening on http://127.0.0.1:18099" -ForegroundColor Green
            }
        } catch {}
    }
    if (-not $startedViaTask) {
        if ($foundNode) {
            Start-Process -FilePath $nodeCmd -ArgumentList "`"$targetGatekeeperDir\server.js`"" -WindowStyle Hidden
            Start-Sleep -Seconds 2
            try {
                $health = Invoke-RestMethod -Uri "http://127.0.0.1:18099/api/gatekeeper/health" -Method Get -TimeoutSec 2 -ErrorAction Stop
                if ($health.status -eq "UP") {
                    Write-Host "   ✅ agy-gatekeeper listening on http://127.0.0.1:18099" -ForegroundColor Green
                }
            } catch {
                Write-Host "   ⚠️ Process started; health check will be ready momentarily." -ForegroundColor Yellow
            }
        } else {
            Write-Host "   ⚠️ 'node' command not found in PATH. Please install Node.js (LTS)." -ForegroundColor Yellow
        }
    }
} else {
    Write-Host "   ✅ agy-gatekeeper is already running and healthy on 127.0.0.1:18099" -ForegroundColor Green
}

# -----------------------------------------------------------------------------
# 7. Workspace Initialization & Control-Plane Refresh
# -----------------------------------------------------------------------------
$wsTargets = @()
if ($WorkspacePath -and (Test-Path $WorkspacePath)) {
    $wsTargets += [System.IO.Path]::GetFullPath($WorkspacePath)
} elseif (Test-Path "C:\Users\parda\OneDrive\Dev\ha") {
    $wsTargets += "C:\Users\parda\OneDrive\Dev\ha"
}

$wsRegPath = Join-Path $geminiConfigDir "orchestrator-workspaces.json"
if (Test-Path $wsRegPath) {
    try {
        $regObj = Read-JsonNoBom -Path $wsRegPath
        $regList = @()
        if ($regObj -is [System.Array]) { $regList = @($regObj | Where-Object { $_ }) }
        elseif ($regObj -is [string] -and $regObj.Trim()) { $regList = @($regObj.Trim()) }
        foreach ($rw in $regList) {
            if ($rw -and (Test-Path $rw) -and ($wsTargets -notcontains $rw)) {
                $wsTargets += $rw
            }
        }
    } catch {}
}

$initScript = Join-Path $scriptDir "bin\agy-init-workspace.ps1"
if (Test-Path $initScript) {
    foreach ($wsDir in $wsTargets) {
        Write-Host "`n🏠 7. Initializing / refreshing workspace: $wsDir..." -ForegroundColor Cyan
        & $initScript -WorkspacePath $wsDir
    }
}

Write-Host "`n🎉 Installation complete!" -ForegroundColor Cyan
Write-Host "Next steps on Windows:"
Write-Host "  1. Initialize any project with full hard gates:"
Write-Host "     agy-init-workspace.ps1 C:\path\to\my-project"
Write-Host "  2. Run external frontier orchestrations:"
Write-Host "     frontier-orchestrate.ps1 --tier ui -p `"Check UI layout`""
Write-Host "  3. Gatekeeper status check:"
Write-Host "     Invoke-RestMethod http://127.0.0.1:18099/api/gatekeeper/health"
