# Installs the built Windows app the way a user does, runs it, checks it and
# uninstalls it. Fails (exit 1) on the first problem.
# Usage: scripts/smoke-windows.ps1 [-Arch x64|arm64]
param([string]$Arch = "x64")
$ErrorActionPreference = "Stop"

function Note($msg) { Write-Host "::notice title=Windows $Arch::$msg" }

$installer = Resolve-Path "dist/SeebawayhGPT-win-$Arch.exe"
$sig = Get-AuthenticodeSignature $installer
Note "Installer $([math]::Round((Get-Item $installer).Length / 1MB)) MB, signature: $($sig.Status)"

# 1. Silent per-user install (what the installer does without the wizard).
Start-Process $installer -ArgumentList "/S" -Wait
$dir = Join-Path $env:LOCALAPPDATA "Programs\SeebawayhGPT"
$app = Join-Path $dir "SeebawayhGPT.exe"
if (!(Test-Path $app)) { throw "App not installed at $app" }
$startMenu = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\SeebawayhGPT.lnk"
$desktop = Join-Path ([Environment]::GetFolderPath("Desktop")) "SeebawayhGPT.lnk"
foreach ($lnk in @($startMenu, $desktop)) { if (!(Test-Path $lnk)) { throw "Missing shortcut $lnk" } }
$uninstallKey = Get-ChildItem "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall" |
	Where-Object { (Get-ItemProperty $_.PSPath).DisplayName -like "SeebawayhGPT*" }
if (!$uninstallKey) { throw "Not listed in Apps & features" }
Note "Installed: app, Start menu and desktop shortcuts, Apps & features entry"

# 2. Launch and check from inside the window (Chrome DevTools protocol).
$proc = Start-Process $app -ArgumentList "--remote-debugging-port=9222" -PassThru
node scripts/smoke-cdp.mjs $Arch
if ($LASTEXITCODE -ne 0) { throw "In-app checks failed" }
if ($proc.HasExited) { throw "App exited on its own" }

# 3. A second launch must not open a second copy.
$second = Start-Process $app -PassThru
if (!$second.WaitForExit(20000)) { throw "A second copy stayed open" }
Note "Second launch handed over to the running app"

# 4. Quit and uninstall.
Get-Process SeebawayhGPT -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Seconds 2
Start-Process (Join-Path $dir "Uninstall SeebawayhGPT.exe") -ArgumentList "/S" -Wait
for ($i = 0; $i -lt 30 -and (Test-Path $app); $i++) { Start-Sleep -Seconds 1 }
if (Test-Path $app) { throw "Uninstall left the app behind" }
if (Test-Path $startMenu) { throw "Uninstall left the Start menu shortcut" }
Note "Uninstalled cleanly"
