# Devin UI 앱 창: 서버를 숨겨서 켜고 Edge 앱 창으로 띄운다.
# 창을 닫으면, 이 스크립트가 켠 서버도 함께 끈다 (이미 켜져 있던 서버는 그대로 둔다)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
$root = $PSScriptRoot
$port = if ($env:PORT) { [int]$env:PORT } else { 8787 }
$url = "http://127.0.0.1:$port"

function Show-Error($text) { [void][System.Windows.Forms.MessageBox]::Show($text, 'Devin UI'); exit 1 }
function Test-Up { try { (Invoke-WebRequest -Uri "$url/" -UseBasicParsing -TimeoutSec 1).StatusCode -eq 200 } catch { $false } }

$server = $null
if (-not (Test-Up)) {
  $ide = @("$env:LOCALAPPDATA\Programs\Devin\Devin.exe", "$env:ProgramFiles\Devin\Devin.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
  if ($ide) { $exe = $ide; $env:ELECTRON_RUN_AS_NODE = '1' }
  else {
    $node = Get-Command node -ErrorAction SilentlyContinue
    if (-not $node) { Show-Error 'Devin IDE 또는 Node.js 를 찾지 못했습니다. Node.js 를 설치한 뒤 다시 실행해 주세요.' }
    $exe = $node.Source
  }
  Remove-Item Env:OPEN_BROWSER -ErrorAction SilentlyContinue
  $server = Start-Process -FilePath $exe -ArgumentList 'server.js' -WorkingDirectory $root -WindowStyle Hidden -PassThru
  Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
  for ($i = 0; $i -lt 60 -and -not (Test-Up); $i++) {
    if ($server.HasExited) { break }
    Start-Sleep -Milliseconds 500
  }
  if (-not (Test-Up)) {
    if (-not $server.HasExited) { & taskkill /PID $server.Id /T /F | Out-Null }
    Show-Error 'Devin UI 서버를 켜지 못했습니다. 이미 같은 포트(8787)를 다른 프로그램이 쓰고 있지 않은지 확인해 주세요.'
  }
}

$browser = @(
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1

if (-not $browser) {
  # 앱 창을 만들 수 있는 브라우저가 없으면 기본 브라우저로 열고, 서버는 그대로 둔다
  Start-Process $url
  exit 0
}

# 전용 프로필을 써서, 이 창이 하나의 독립된 브라우저 프로세스가 되게 한다 (닫힘을 알아챌 수 있다)
$profile = "$env:LOCALAPPDATA\devin-ui\app-profile"
$window = Start-Process -FilePath $browser -PassThru -ArgumentList "--app=$url", "--user-data-dir=`"$profile`"", '--no-first-run', '--no-default-browser-check', '--window-size=1500,950'
$window.WaitForExit()

if ($server -and -not $server.HasExited) { & taskkill /PID $server.Id /T /F | Out-Null }
