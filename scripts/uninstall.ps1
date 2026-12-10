# Fluxing uninstaller for Windows. Quit Fluxer first.
#   powershell -ExecutionPolicy Bypass -File scripts\uninstall.ps1                 removes Fluxing and every extension
#   powershell -ExecutionPolicy Bypass -File scripts\uninstall.ps1 -Extension ID   removes one extension
#     (Fluxing goes too when no extension is left)
param([string[]]$Extension = @())
$ErrorActionPreference = 'Stop'

$FluxingDir = Join-Path $env:LOCALAPPDATA 'fluxing'
$LegacyDir = Join-Path $env:LOCALAPPDATA 'fluxer-multiguild'
$RunKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$extensionsDir = Join-Path $FluxingDir 'extensions'

function Remove-ProfileFiles([string[]]$Names) {
	Get-ChildItem -LiteralPath $env:APPDATA -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^fluxer' } | ForEach-Object {
		foreach ($name in $Names) {
			$file = Join-Path $_.FullName $name
			if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file -Force }
		}
	}
}

if ($Extension.Count -gt 0) {
	foreach ($id in $Extension) {
		if ($id -notmatch '^[a-z0-9][a-z0-9-]{0,63}$') { Write-Error "fluxing: bad extension id: $id"; exit 1 }
		foreach ($suffix in @('', '.old', '.new')) {
			$dir = Join-Path $extensionsDir "$id$suffix"
			if (Test-Path -LiteralPath $dir) { Remove-Item -LiteralPath $dir -Recurse -Force }
		}
		Remove-ProfileFiles @("$id.json")
		Write-Host "Extension $id removed."
	}
	$left = @(Get-ChildItem -LiteralPath $extensionsDir -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -notmatch '\.(old|new)$' })
	if ($left.Count -gt 0) { Write-Host "Fluxing stays: $($left.Count) other extension(s) installed. Start Fluxer again."; exit 0 }
	Write-Host 'No extension left: removing Fluxing too.'
}

foreach ($apply in @((Join-Path $FluxingDir 'system\apply.ps1'), (Join-Path $LegacyDir 'apply.ps1'))) {
	if (Test-Path -LiteralPath $apply) {
		& $apply -Remove
		if ($LASTEXITCODE -ne 0) { Write-Host 'The original app could not be restored. Quit Fluxer completely, then run this script again.'; exit 1 }
	}
}
Remove-ItemProperty -Path $RunKey -Name 'fluxing' -ErrorAction SilentlyContinue
Remove-ItemProperty -Path $RunKey -Name 'fluxer-multiguild' -ErrorAction SilentlyContinue
$ids = @(Get-ChildItem -LiteralPath $extensionsDir -Directory -ErrorAction SilentlyContinue | ForEach-Object { ($_.Name -replace '\.(old|new)$', '') + '.json' })
Remove-ProfileFiles ($ids + @('fluxing.json', 'fluxing.loading', 'fluxer-multiguild.json', 'fluxer-multiguild.loading'))
foreach ($dir in @($FluxingDir, $LegacyDir)) { if (Test-Path -LiteralPath $dir) { Remove-Item -LiteralPath $dir -Recurse -Force } }
Write-Host 'Fluxing removed. Start Fluxer again.'
