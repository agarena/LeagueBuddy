$ErrorActionPreference = 'Continue'
Set-Location -LiteralPath 'C:\Users\38221\Desktop\myprojects\英雄联盟自动化'
$log = Join-Path (Get-Location) '.real-report-run.log'
$exitFile = Join-Path (Get-Location) '.real-report-exit.txt'
Remove-Item $log, $exitFile -ErrorAction SilentlyContinue
"start $(Get-Date -Format o)" | Out-File $log -Encoding utf8
& npx electron scripts/export-real-report.js --count=300 *>> $log
"exit=$LASTEXITCODE" | Out-File $exitFile -Encoding utf8
