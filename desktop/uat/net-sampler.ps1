# Private UAT 0.1.3 -> 0.1.4 (#119): records Stratovell's TCP connections once a second until the stop file exists.
#
# User-mode only: it lists connections with Get-NetTCPConnection. It installs no driver and starts no packet
# capture (no pktmon, no netsh trace). Run only by desktop/uat/upgrade-uat.mjs on a GitHub-hosted Windows runner.

param(
  [Parameter(Mandatory = $true)][string]$Out,
  [Parameter(Mandatory = $true)][string]$StopFile,
  [int]$IntervalMs = 1000
)

$ErrorActionPreference = 'Stop'
"time,pid,local,localPort,remote,remotePort,state" | Set-Content -Path $Out -Encoding utf8
while (-not (Test-Path -LiteralPath $StopFile)) {
  $ids = @(Get-Process -Name 'Stratovell' -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
  if ($ids.Count -gt 0) {
    $now = (Get-Date).ToUniversalTime().ToString('o')
    Get-NetTCPConnection -OwningProcess $ids -ErrorAction SilentlyContinue | ForEach-Object {
      "$now,$($_.OwningProcess),$($_.LocalAddress),$($_.LocalPort),$($_.RemoteAddress),$($_.RemotePort),$($_.State)"
    } | Add-Content -Path $Out -Encoding utf8
  }
  Start-Sleep -Milliseconds $IntervalMs
}
