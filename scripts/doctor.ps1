# Fluxing diagnostic for Windows.
#   powershell -ExecutionPolicy Bypass -File scripts\doctor.ps1
# It uses the Fluxer program itself as a script runtime, so nothing else is needed.
$ErrorActionPreference = 'Stop'

$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$Root = Split-Path -Parent $Here
$script = Join-Path $Root 'tools\doctor.cjs'
$dirs = @()
$exe = $null
foreach ($name in @('fluxer_desktop', 'fluxer_desktop_canary', 'fluxer_app')) {
	$current = Join-Path (Join-Path $env:LOCALAPPDATA $name) 'current'
	if (-not (Test-Path -LiteralPath (Join-Path $current 'resources'))) { continue }
	$dirs += $current
	if (-not $exe) {
		$exe = Get-ChildItem -LiteralPath $current -Filter 'Fluxer*.exe' | Where-Object { $_.Name -notmatch 'ExecutionStub' } | Select-Object -First 1
	}
}
if (-not $exe) { Write-Host 'fluxing: no Fluxer install found.'; exit 2 }
$env:ELECTRON_RUN_AS_NODE = '1'
try {
	& $exe.FullName $script @dirs | Out-Host
	exit $LASTEXITCODE
} finally {
	Remove-Item Env:\ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
}
