# Fluxing installer for Windows. Unofficial, not affiliated with Fluxer.
# Usage (in PowerShell, from this directory):
#   powershell -ExecutionPolicy Bypass -File scripts\install.ps1 [-All] [-DryRun] [-Extension DIR[,DIR]] [FLUXER_ROOT...]
#   FLUXER_ROOT: a Fluxer install root, the directory that contains "current\resources".
#   Without roots, the usual places in %LOCALAPPDATA% are searched.
#   -Extension: also install the extension(s) in DIR (a folder with a manifest.json).
#   Fluxing itself is installed only when it is missing or older than this copy
#   (-ForceFluxing installs it anyway). -All skips the question. -DryRun changes nothing.
# Needs no administrator rights: Fluxer is installed in your user profile.
param(
	[switch]$All,
	[switch]$DryRun,
	[switch]$ForceFluxing,
	[string[]]$Extension = @(),
	[Parameter(ValueFromRemainingArguments = $true)][string[]]$Roots
)
$ErrorActionPreference = 'Stop'

$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$Root = Split-Path -Parent $Here
$FluxingDir = Join-Path $env:LOCALAPPDATA 'fluxing'
$SystemDir = Join-Path $FluxingDir 'system'
$LegacyDir = Join-Path $env:LOCALAPPDATA 'fluxer-multiguild'
$RunKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$Markers = @('fluxing-shim-v1', 'fluxer-multiguild-shim-v1')

function Test-Shim([string]$File) {
	if (-not (Test-Path -LiteralPath $File -PathType Leaf)) { return $false }
	if ((Get-Item -LiteralPath $File).Length -ge 262144) { return $false }
	$text = [System.Text.Encoding]::ASCII.GetString([System.IO.File]::ReadAllBytes($File))
	foreach ($marker in $Markers) { if ($text.Contains($marker)) { return $true } }
	return $false
}

# Reads and checks a manifest.json (same rules as loader\common\manifest.cjs, in short).
function Read-Manifest([string]$Dir) {
	$m = Get-Content -LiteralPath (Join-Path $Dir 'manifest.json') -Raw | ConvertFrom-Json
	if ($m.id -notmatch '^[a-z0-9][a-z0-9-]{0,63}$') { throw "bad id in $Dir" }
	if ($m.version -notmatch '^\d{1,6}\.\d{1,6}\.\d{1,6}$') { throw "bad version in $Dir" }
	foreach ($file in $m.files) {
		if ($file -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}(/[A-Za-z0-9][A-Za-z0-9._-]{0,127}){0,3}$' -or $file -eq 'manifest.json') { throw "bad file name in $Dir : $file" }
		if (-not (Test-Path -LiteralPath (Join-Path $Dir $file) -PathType Leaf)) { throw "$file is missing in $Dir" }
	}
	return $m
}

# Copies a manifest and its files into Target, through Target.new and Target.old.
function Install-Folder([string]$Source, $Manifest, [string]$Target) {
	$fresh = "$Target.new"
	$old = "$Target.old"
	if (Test-Path -LiteralPath $fresh) { Remove-Item -LiteralPath $fresh -Recurse -Force }
	New-Item -ItemType Directory -Force -Path $fresh | Out-Null
	foreach ($file in @('manifest.json') + @($Manifest.files)) {
		$destination = Join-Path $fresh $file
		New-Item -ItemType Directory -Force -Path (Split-Path $destination) | Out-Null
		Copy-Item -LiteralPath (Join-Path $Source $file) -Destination $destination -Force
	}
	if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old -Recurse -Force }
	if (Test-Path -LiteralPath $Target) { Move-Item -LiteralPath $Target -Destination $old }
	Move-Item -LiteralPath $fresh -Destination $Target
}

$loader = Read-Manifest (Join-Path $Root 'loader')
$installed = $null
try { $installed = Read-Manifest (Join-Path $FluxingDir 'loader') } catch { }
$updateLoader = $ForceFluxing -or -not $installed -or ([version]$loader.version -gt [version]$installed.version)
$extensions = @()
foreach ($dir in $Extension) {
	$path = (Resolve-Path -LiteralPath $dir).Path
	$extensions += [pscustomobject]@{ Dir = $path; Manifest = (Read-Manifest $path) }
}

# Banner.
Write-Host ''
Write-Host '  F L U X I N G' -ForegroundColor Blue
Write-Host ("  unofficial extensions for Fluxer - v{0}" -f $loader.version) -ForegroundColor DarkGray
foreach ($one in $extensions) { Write-Host ("  -> {0} v{1}" -f $one.Manifest.name, $one.Manifest.version) }
Write-Host ''

# 1. Find the Fluxer installs.
if (-not $Roots -or $Roots.Count -eq 0) {
	$Roots = @('fluxer_desktop', 'fluxer_desktop_canary', 'fluxer_app') | ForEach-Object { Join-Path $env:LOCALAPPDATA $_ }
}
$found = @()
foreach ($one in $Roots) {
	if (Test-Path -LiteralPath (Join-Path $one 'current\resources\app.asar')) { $found += (Resolve-Path -LiteralPath $one).Path }
}
if ($found.Count -eq 0) { Write-Error 'fluxing: no Fluxer install found. Pass its root: scripts\install.ps1 C:\path\to\fluxer_desktop'; exit 1 }

# 2. Choose.
$chosen = $found
if (-not $All -and $found.Count -gt 1 -and [Environment]::UserInteractive) {
	Write-Host 'Where do you want Fluxing?'
	for ($i = 0; $i -lt $found.Count; $i++) {
		$note = ''
		if (Test-Shim (Join-Path $found[$i] 'current\resources\app.asar')) { $note = '  (installed)' }
		Write-Host ("  {0}. {1}{2}" -f ($i + 1), $found[$i], $note)
	}
	$answer = Read-Host 'Numbers separated by spaces (Enter = all)'
	if ($answer.Trim() -ne '') {
		$chosen = @()
		foreach ($part in ($answer -split '[ ,]+')) {
			$n = 0
			if ([int]::TryParse($part, [ref]$n) -and $n -ge 1 -and $n -le $found.Count) { $chosen += $found[$n - 1] }
		}
	}
}

if ($DryRun) {
	Write-Host 'Dry run: nothing is changed. A real run would do this:'
	if ($updateLoader) { Write-Host "  - install Fluxing $($loader.version) in $FluxingDir\loader" }
	else { Write-Host "  - keep Fluxing $($installed.version) (not older than this copy)" }
	foreach ($one in $extensions) { Write-Host "  - install the extension $($one.Manifest.id) $($one.Manifest.version)" }
	foreach ($one in $found) {
		if ($chosen -contains $one) { Write-Host "  - ${one}: move current\resources\app.asar to current\resources\fluxing\app.asar, put the shim in its place" }
		else { Write-Host "  - ${one}: not selected; put the original app back if Fluxing is there" }
	}
	if (Test-Path -LiteralPath $LegacyDir) { Write-Host "  - remove what fluxer-multiguild 1.0 left ($LegacyDir and its start-up entry)" }
	Write-Host '  - add a start-up entry (your user only) that puts the shim back after a Fluxer update'
	exit 0
}
if ($chosen.Count -eq 0) { Write-Host 'Nothing selected. Nothing was changed. To remove Fluxing, run scripts\uninstall.ps1'; exit 0 }

# 3. Fluxer must be closed: Windows does not let a running app's files be moved.
$running = @(Get-Process -ErrorAction SilentlyContinue | Where-Object {
	$p = $null
	try { $p = $_.Path } catch { }
	if (-not $p) { return $false }
	foreach ($one in $found) { if ($p.StartsWith($one, [System.StringComparison]::OrdinalIgnoreCase)) { return $true } }
	return $false
})
if ($running.Count -gt 0) {
	Write-Host 'Fluxer is running. Quit it completely (tray icon > Quit), then run this script again.'
	exit 4
}

# 4. Loader and extensions.
New-Item -ItemType Directory -Force -Path (Join-Path $FluxingDir 'extensions') | Out-Null
if ($updateLoader) {
	Install-Folder (Join-Path $Root 'loader') $loader (Join-Path $FluxingDir 'loader')
	Write-Host "Fluxing $($loader.version) installed in $FluxingDir"
} else {
	Write-Host "Fluxing $($installed.version) is already installed"
}
foreach ($one in $extensions) {
	Install-Folder $one.Dir $one.Manifest (Join-Path (Join-Path $FluxingDir 'extensions') $one.Manifest.id)
	Write-Host "Extension $($one.Manifest.name) $($one.Manifest.version) installed"
}

# 5. The shim. An install chosen before and not chosen now gets its original app back.
New-Item -ItemType Directory -Force -Path $SystemDir | Out-Null
Copy-Item -LiteralPath (Join-Path $Root 'windows\apply.ps1') -Destination (Join-Path $SystemDir 'apply.ps1') -Force
Copy-Item -LiteralPath (Join-Path $Root 'shim\app.asar') -Destination (Join-Path $SystemDir 'app.asar') -Force
$apply = Join-Path $SystemDir 'apply.ps1'
if (Test-Path -LiteralPath (Join-Path $SystemDir 'roots.txt')) { & $apply -Remove | Out-Null }
Set-Content -LiteralPath (Join-Path $SystemDir 'roots.txt') -Value $chosen -Encoding UTF8
& $apply
if ($LASTEXITCODE -ne 0) { Write-Host 'The shim could not be put in place. Is Fluxer still running?'; exit 1 }

# 6. After a Fluxer update the shim is gone. It is put back when Fluxer quits
#    for the update (see loader\main.cjs) and, as a second chance, each time you sign in.
$command = 'powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $apply + '"'
Set-ItemProperty -Path $RunKey -Name 'fluxing' -Value $command

# 7. fluxer-multiguild 1.0: its start-up entry and files are replaced by Fluxing.
Remove-ItemProperty -Path $RunKey -Name 'fluxer-multiguild' -ErrorAction SilentlyContinue
if (Test-Path -LiteralPath $LegacyDir) {
	Remove-Item -LiteralPath $LegacyDir -Recurse -Force
	Write-Host "Removed the files of fluxer-multiguild 1.0 ($LegacyDir)"
}

Write-Host ''
Write-Host 'Done. Start Fluxer. To check the installation, run scripts\doctor.ps1'
