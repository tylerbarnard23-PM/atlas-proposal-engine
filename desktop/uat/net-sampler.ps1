# Private UAT 0.1.3 -> 0.1.4 (#119): records Stratovell's TCP connections once a second until the stop file exists.
#
# User-mode only: it lists connections with Get-NetTCPConnection. It installs no driver and starts no packet
# capture (no pktmon, no netsh trace). Run only by desktop/uat/upgrade-uat.mjs on a GitHub-hosted Windows runner.
#
# A heartbeat row is written only after a successful pass: the process list and the connection query both worked.
# "Nothing found" is a success (no Stratovell process, or a process with no TCP connection: both queries report
# ObjectNotFound). Any other error is a failed query: an error row is written instead of a heartbeat, and the
# sampler carries on. desktop/uat/networkCoverage.mjs fails coverage on any failed query.

param(
  [Parameter(Mandatory = $true)][string]$Out,
  [Parameter(Mandatory = $true)][string]$StopFile,
  [int]$IntervalMs = 1000
)

$ErrorActionPreference = 'Stop'

function Test-NotFound($err) {
  return $err.CategoryInfo.Category -eq 'ObjectNotFound'
}

"time,kind,pid,local,localPort,remote,remotePort,state" | Set-Content -Path $Out -Encoding utf8
while (-not (Test-Path -LiteralPath $StopFile)) {
  $now = (Get-Date).ToUniversalTime().ToString('o')
  try {
    $ids = @()
    try {
      $ids = @(Get-Process -Name 'Stratovell' -ErrorAction Stop | ForEach-Object { $_.Id })
    } catch {
      if (-not (Test-NotFound $_)) { throw }
    }
    $rows = @()
    if ($ids.Count -gt 0) {
      try {
        $rows = @(Get-NetTCPConnection -OwningProcess $ids -ErrorAction Stop | ForEach-Object {
          "$now,tcp,$($_.OwningProcess),$($_.LocalAddress),$($_.LocalPort),$($_.RemoteAddress),$($_.RemotePort),$($_.State)"
        })
      } catch {
        if (-not (Test-NotFound $_)) { throw }
      }
    }
    $rows += "$now,heartbeat,$($ids.Count),,,,,"
    $rows | Add-Content -Path $Out -Encoding utf8
  } catch {
    $msg = ($_.Exception.Message -replace '[,\r\n]', ' ')
    "$now,error,,,,,,$msg" | Add-Content -Path $Out -Encoding utf8
  }
  Start-Sleep -Milliseconds $IntervalMs
}
