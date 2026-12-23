# Devin UI 설치: 바탕화면과 시작 메뉴에 "Devin UI" 아이콘을 만든다. -Remove 로 지운다
param([switch]$Remove)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$root = $PSScriptRoot
$links = @(
  (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Devin UI.lnk'),
  (Join-Path ([Environment]::GetFolderPath('Programs')) 'Devin UI.lnk')
)

if ($Remove) {
  $links | Where-Object { Test-Path $_ } | Remove-Item -Force
  [void][System.Windows.Forms.MessageBox]::Show('바탕화면과 시작 메뉴의 Devin UI 아이콘을 지웠습니다. (폴더는 그대로 있습니다)', 'Devin UI')
  exit 0
}

if (-not (Test-Path (Join-Path $root 'server.js'))) {
  [void][System.Windows.Forms.MessageBox]::Show('server.js 가 없습니다. 압축을 한 폴더에 모두 풀고 다시 실행해 주세요.', 'Devin UI')
  exit 1
}

# 로고(PNG)를 정사각형 아이콘(.ico)으로 만든다
$icon = Join-Path $root 'app.ico'
$logo = [System.Drawing.Image]::FromFile((Join-Path $root 'public\logo.png'))
$canvas = New-Object System.Drawing.Bitmap 256, 256
$g = [System.Drawing.Graphics]::FromImage($canvas)
$g.InterpolationMode = 'HighQualityBicubic'; $g.SmoothingMode = 'HighQuality'
$scale = [Math]::Min(236 / $logo.Width, 236 / $logo.Height)
$w = [int]($logo.Width * $scale); $h = [int]($logo.Height * $scale)
$g.DrawImage($logo, [int]((256 - $w) / 2), [int]((256 - $h) / 2), $w, $h)
$g.Dispose(); $logo.Dispose()
$png = New-Object System.IO.MemoryStream
$canvas.Save($png, [System.Drawing.Imaging.ImageFormat]::Png); $canvas.Dispose()
$bytes = $png.ToArray()
$out = New-Object System.IO.MemoryStream
$bw = New-Object System.IO.BinaryWriter $out
$bw.Write([UInt16]0); $bw.Write([UInt16]1); $bw.Write([UInt16]1)                       # 아이콘 머리글: 그림 1장
$bw.Write([byte]0); $bw.Write([byte]0); $bw.Write([byte]0); $bw.Write([byte]0)         # 256x256, 색 수·예약 0
$bw.Write([UInt16]1); $bw.Write([UInt16]32); $bw.Write([UInt32]$bytes.Length); $bw.Write([UInt32]22)
$bw.Write($bytes); $bw.Flush()
[System.IO.File]::WriteAllBytes($icon, $out.ToArray())

$shell = New-Object -ComObject WScript.Shell
foreach ($path in $links) {
  $link = $shell.CreateShortcut($path)
  $link.TargetPath = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
  $link.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$root\app.ps1`""
  $link.WorkingDirectory = $root
  $link.IconLocation = $icon
  $link.WindowStyle = 7
  $link.Description = 'Devin UI'
  $link.Save()
}
[void][System.Windows.Forms.MessageBox]::Show("설치했습니다.`n바탕화면의 'Devin UI' 아이콘을 눌러 시작하세요.`n창을 닫으면 서버도 함께 꺼집니다.`n`n이 폴더를 옮기면 install.cmd 를 다시 실행해 주세요.", 'Devin UI')
