param([Parameter(Mandatory = $true)][string]$Name, [switch]$Cold)
$ErrorActionPreference = 'Stop'
$device = '127.0.0.1:15555'
$hdc = 'C:/Program Files/Huawei/DevEco Studio/sdk/default/openharmony/toolchains/hdc.exe'

function Get-Layout {
  $lines = @(devecocli ui layout --device $device 2>$null)
  if ($LASTEXITCODE -ne 0) { throw 'Could not read device layout' }
  return $lines
}

function Tap-Match([string[]]$Layout, [string]$Pattern, [switch]$Long) {
  $line = $Layout | Where-Object { $_ -match $Pattern } | Select-Object -First 1
  if (!$line -or $line -notmatch '\[(\d+),(\d+),(\d+),(\d+)\]') { throw "Missing node $Pattern" }
  $x = [int](([int]$Matches[1] + [int]$Matches[3]) / 2)
  $y = [int](([int]$Matches[2] + [int]$Matches[4]) / 2)
  $action = if ($Long) { 'longclick' } else { 'click' }
  devecocli ui $action $x $y --device $device | Select-String 'click at'
  if ($LASTEXITCODE -ne 0) { throw "Click failed $Pattern" }
}

if ($Cold) { & $hdc -t $device shell aa force-stop com.reqir.misakaquiz }
& $hdc -t $device shell aa start -b com.huawei.hmos.filemanager -a MainAbility
Tap-Match (Get-Layout) ('Text .*"' + [regex]::Escape($Name) + '"') -Long
Tap-Match (Get-Layout) 'MenuItem .*"分享"'
$sheet = Get-Layout
Tap-Match $sheet 'Button#more_button'
Tap-Match (Get-Layout) 'Button#com\.reqir\.misakaquiz0'
Start-Sleep -Milliseconds 1400
Get-Layout | Select-String '返回|导入题库|张|重新分享|另存为|标准 docx|What is two|m3_test|quiz-share|选项|解析失败|没有识别' | Select-Object -First 24
