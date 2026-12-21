$ErrorActionPreference = "Stop"
$AppDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$Port = if ($env:PORT) { $env:PORT } else { 3000 }

Write-Host "Starting Daily Vocab server on port $Port..." -ForegroundColor Cyan
$serverProc = Start-Process -FilePath "node" -ArgumentList "`"$AppDir\server.js`"" -NoNewWindow -PassThru

Start-Sleep -Seconds 2
Write-Host ""
Write-Host "Opening SSH reverse port-forwarding tunnel for your phone..." -ForegroundColor Cyan
Write-Host "Keep this window open while using the app on your phone. Press Ctrl+C to stop." -ForegroundColor Yellow
Write-Host ""

try {
  & ssh -o StrictHostKeyChecking=no -o ServerAliveInterval=30 -R 80:127.0.0.1:$Port nokey@localhost.run
} finally {
  if ($serverProc -and -not $serverProc.HasExited) {
    Stop-Process -Id $serverProc.Id -Force -ErrorAction SilentlyContinue
  }
}
