# H! Voice first run on Windows, through the real window: the Download button is pressed
# through UI Automation, the way a screen reader would (msedgedriver can't attach to the
# app's web view: "DevToolsActivePort file doesn't exist"). Progress is read from the model
# file growing on disk and from the window's texts. $env:H_NET_CUT / $env:H_NET_RESTORE
# (PowerShell) cut the line at 20%.
# usage: voice-firstrun-win.ps1 -App C:\...\h-voice.exe -Report out\voice-firstrun.txt
param([string]$App, [string]$Report)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$A = [System.Windows.Automation.AutomationElement]
$Scope = [System.Windows.Automation.TreeScope]  # PowerShell names ignore case: keep apart from $lines
$CT = [System.Windows.Automation.ControlType]
$cutS = if ($env:H_NET_CUT_S) { [int]$env:H_NET_CUT_S } else { 240 }
$dir = Join-Path ([Environment]::GetFolderPath('ApplicationData')) 'app.h-apps.voice\models'
$final = Join-Path $dir 'ggml-base-q5_1.bin'; $part = "$final.part"
$SIZE = 59707625   # ggml-base-q5_1.bin, bytes
function Say($m) { $l = "$((Get-Date).ToUniversalTime().ToString('HH:mm:ss')) $m"; Write-Host $l; Add-Content -Path $Report -Value $l -Encoding utf8 }
function MainWindow {
  $c = New-Object System.Windows.Automation.PropertyCondition($A::NameProperty, 'H! Voice')
  foreach ($w in $A::RootElement.FindAll($Scope::Children, $c)) {
    # The small speaking overlay has the same title; the main window is the big one.
    if ($w.Current.BoundingRectangle.Height -gt 300) { return $w }
  }
  return $null
}
function Texts($w) {
  $out = @()
  foreach ($e in $w.FindAll($Scope::Descendants, [System.Windows.Automation.Condition]::TrueCondition)) {
    try { $n = $e.Current.Name; if ($n) { $out += "$($e.Current.ControlType.ProgrammaticName -replace 'ControlType.',''): $n" } } catch {}
  }
  return $out
}
# The button of the model under test (its HTML id is its automation id), never
# another model's: pressing another model's Download is a different thing to test.
function BaseButton($w) {
  $c = New-Object System.Windows.Automation.PropertyCondition($A::AutomationIdProperty, 'btn-base')
  return $w.FindFirst($Scope::Descendants, $c)
}
function PressDownload($w) {
  $b = BaseButton $w
  if (-not $b) { return 'no button btn-base' }
  if ($b.Current.Name -notmatch '^(تنزيل|Download)$') { return "btn-base says $($b.Current.Name)" }
  $b.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke(); return 'pressed'
}

Say "data folder: $dir"
Start-Process -FilePath $App
$w = $null
for ($i = 0; $i -lt 60 -and -not $w; $i++) { Start-Sleep 1; $w = MainWindow }
if (-not $w) { Say 'FAIL: the H! Voice window never appeared'; exit 1 }
Start-Sleep 5
$lines = Texts $w
Say "window texts: $($lines.Count) lines"
if (($lines -join "`n") -match 'not managed|must call|panicked') { Say "FAIL: the window shows an internal error: $($lines[0..2] -join ' | ')"; exit 1 }
if ($lines.Count -lt 5) { Say "FAIL: the window looks empty: $($lines -join ' | ')"; exit 1 }
$r = PressDownload $w; Say $r; if ($r -ne 'pressed') { Say "FAIL: could not press Download ($r)"; exit 1 }
$cut = $null; $restored = $false; $last = -1; $lastChange = Get-Date; $tries = 1; $start = Get-Date; $msgs = @()
while ($true) {
  $now = Get-Date
  if ((Test-Path $final) -and (Get-Item $final).Length -eq $SIZE) { Say "installed in $([int]($now - $start).TotalSeconds) s"; break }
  $got = if (Test-Path $part) { (Get-Item $part).Length } else { 0 }
  $pct = [int][math]::Floor($got * 100 / $SIZE)
  if ($got -ne $last) { $last = $got; $lastChange = $now }
  if (-not $cut -and $env:H_NET_CUT -and $pct -ge 20) { Invoke-Expression $env:H_NET_CUT; $cut = $now; Say "network cut at $pct%" }
  if ($cut -and -not $restored -and ($now - $cut).TotalSeconds -ge $cutS) { Invoke-Expression $env:H_NET_RESTORE; $restored = $true; $lastChange = $now; Say 'network back' }
  $w = MainWindow
  $lines = if ($w) { Texts $w } else { @() }
  $m = $lines | Where-Object { $_ -match '^Text: .*(انقطع|توقف|ما گدرت|stopped|dropped|connection|internet|النت)' } | Select-Object -First 1
  if ($m -and $msgs -notcontains $m) { $msgs += $m; Say "message: $m"; $lastChange = $now }
  # Stopped with a message and the button says Download again: a person presses it again.
  $bb = if ($w) { BaseButton $w } else { $null }
  if ($m -and $bb -and $bb.Current.Name -match '^(تنزيل|Download)$') {
    if ($tries -ge 3) { Say "FAIL: gave up after $tries tries"; exit 1 }
    if ($cut -and -not $restored) {
      $left = $cutS - ($now - $cut).TotalSeconds; if ($left -gt 0) { Start-Sleep -Seconds $left }
      Invoke-Expression $env:H_NET_RESTORE; $restored = $true; Say 'network back'
    }
    $tries++; Say "pressing Download again (try $tries): $(PressDownload $w)"; $lastChange = Get-Date
  }
  # While the line is dead on purpose, no progress is expected; the 3-minute check counts from when it comes back.
  if (-not ($cut -and -not $restored) -and ($now - $lastChange).TotalSeconds -ge 180) { Say "FAIL: nothing moved for 3 minutes at $pct%"; exit 1 }
  if (($now - $start).TotalSeconds -ge 2400) { Say "FAIL: not done in 40 minutes (at $pct%)"; exit 1 }
  Start-Sleep 3
}
if (($msgs -join "`n") -match 'error sending request|reqwest|hyper|os error|status code') { Say 'FAIL: a code error was shown'; exit 1 }
Say "tries: $tries"
Get-Process | Where-Object { $_.Path -eq $App } | Stop-Process -Force -ErrorAction SilentlyContinue
exit 0
