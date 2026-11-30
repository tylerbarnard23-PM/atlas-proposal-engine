# Private UAT 0.1.3 -> 0.1.4 (#119): records Stratovell's TCP connections once a second until the stop file exists.
#
# User-mode only: it lists connections with Get-NetTCPConnection. It installs no driver and starts no packet
# capture (no pktmon, no netsh trace). Run only by desktop/uat/upgrade-uat.mjs on a GitHub-hosted Windows runner.
#
# Every pass writes a heartbeat row, so the driver can prove the sampler was looking during each tested phase
# (desktop/uat/networkCoverage.mjs). A failed pass writes an error row and the sampler carries on.

param(
  [Parameter(Mandatory = $true)][string]$Out,
  [Parameter(Mandatory = $true)][string]$StopFile,
  [int]$IntervalMs = 1000
)

$ErrorActionPreference = 'Stop'
"time,kind,pid,local,localPort,remote,remotePort,state" | Set-Content -Path $Out -Encoding utf8
while (-not (Test-Path -LiteralPath $StopFile)) {
  $now = (Get-Date).ToUniversalTime().ToString('o')
  try {
    $ids = @(Get-Process -Name 'Stratovell' -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
    $rows = @()
    if ($ids.Count -gt 0) {
      $rows = @(Get-NetTCPConnection -OwningProcess $ids -ErrorAction SilentlyContinue | ForEach-Object {
        "$now,tcp,$($_.OwningProcess),$($_.LocalAddress),$($_.LocalPort),$($_.RemoteAddress),$($_.RemotePort),$($_.State)"
      })
    }
    $rows += "$now,heartbeat,$($ids.Count),,,,,"
    $rows | Add-Content -Path $Out -Encoding utf8
  } catch {
    $msg = ($_.Exception.Message -replace '[,\r\n]', ' ')
    "$now,error,,,,,,$msg" | Add-Content -Path $Out -Encoding utf8
  }
  Start-Sleep -Milliseconds $IntervalMs
}
