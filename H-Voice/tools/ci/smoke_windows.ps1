# Smoke test of the built Windows installer on a real Windows machine.
param([string]$Installer, [string]$Model, [string]$WavEn, [string]$WavAr, [string]$Out)
$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Force -Path $Out | Out-Null
$fail = 0

Write-Host "== install silently: $Installer"
Start-Process -FilePath $Installer -ArgumentList "/S" -Wait
$exe = Get-ChildItem -Path "$env:LOCALAPPDATA", "$env:ProgramFiles" -Recurse -Filter "h-voice.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $exe) { Write-Host "FAIL: installed h-voice.exe not found"; exit 1 }
Write-Host "installed at $($exe.FullName)"

function SelfTest($name, $argList) {
  $json = Join-Path $Out "$name.json"
  # Start-Process joins arguments with spaces, so quote any that contain one.
  $all = (@("--self-test") + $argList + @("--out", $json)) | ForEach-Object { if ($_ -match '\s') { '"' + $_ + '"' } else { $_ } }
  $p = Start-Process -FilePath $exe.FullName -ArgumentList $all -Wait -PassThru
  $r = Get-Content $json -Raw -Encoding UTF8
  Write-Host "$name (exit $($p.ExitCode)): $r"
  return @($p.ExitCode, ($r | ConvertFrom-Json))
}

$x = SelfTest "info" @("info"); if ($x[0] -ne 0) { $fail = 1 }
if (-not $x[1].result.compat_engine) { Write-Host "FAIL: the engine for processors without AVX2 is not installed"; $fail = 1 }
# The path a processor without AVX2 takes: the separate engine process.
$env:H_VOICE_TEST_OLD_CPU = "1"
$x = SelfTest "old-cpu" @("transcribe", "--model", $Model, "--wav", $WavEn, "--lang", "auto")
Remove-Item Env:H_VOICE_TEST_OLD_CPU
if ($x[0] -ne 0 -or -not $x[1].result.text -or $x[1].result.engine -notlike "any processor*") { Write-Host "FAIL: transcription with the engine for any processor"; $fail = 1 }
$x = SelfTest "load" @("load", "--model", $Model); if ($x[0] -ne 0) { $fail = 1 }
$x = SelfTest "en" @("transcribe", "--model", $Model, "--wav", $WavEn, "--lang", "auto")
if ($x[0] -ne 0 -or -not $x[1].result.text) { Write-Host "FAIL: English transcription"; $fail = 1 }
$x = SelfTest "ar" @("transcribe", "--model", $Model, "--wav", $WavAr, "--lang", "auto")
if ($x[0] -ne 0 -or -not $x[1].result.text) { Write-Host "FAIL: Arabic transcription"; $fail = 1 }
if ($x[1].result.language -ne "ar") { Write-Host "FAIL: Arabic clip detected as $($x[1].result.language)"; $fail = 1 }
# Same clips with Whisper's full window ("Accurate" setting), to compare speed (not a pass/fail check).
$x = SelfTest "en-full" @("transcribe", "--model", $Model, "--wav", $WavEn, "--lang", "auto", "--full-window")
$x = SelfTest "ar-full" @("transcribe", "--model", $Model, "--wav", $WavAr, "--lang", "auto", "--full-window")

Write-Host "== paste into another app"
$box = Join-Path $Out "box.txt"
$target = Start-Process -FilePath "powershell" -ArgumentList "-NoProfile", "-STA", "-File", "$PSScriptRoot\paste_target.ps1", "-Out", $box -PassThru
Start-Sleep -Seconds 4
$x = SelfTest "paste" @("paste", "--text", "هلو شلونك Hello H! Voice", "--delay-ms", "500")
Start-Sleep -Seconds 2
$got = if (Test-Path $box) { Get-Content $box -Raw -Encoding UTF8 } else { "" }
Write-Host "box: [$got]"
if ($got -notlike "*Hello H! Voice*") { Write-Host "PASTE NOT VERIFIED (the runner may not give a real desktop session)"; "unverified" | Out-File (Join-Path $Out "paste-unverified.txt") }
Stop-Process -Id $target.Id -ErrorAction SilentlyContinue

Write-Host "== paste into an app whose keyboard is Arabic"
# Most people in Iraq type with the Arabic keyboard on. The paste keys must still
# be Ctrl+V there, not a stray letter, or the text is lost when the clipboard goes back.
$boxAr = Join-Path $Out "box-ar.txt"
Set-Clipboard -Value "النص القديم بالحافظة"
$target = Start-Process -FilePath "powershell" -ArgumentList "-NoProfile", "-STA", "-File", "$PSScriptRoot\paste_target.ps1", "-Out", $boxAr, "-Layout", "00000401" -PassThru
Start-Sleep -Seconds 4
$x = SelfTest "paste-ar-kbd" @("paste", "--text", "هلو شلونك Hello H! Voice", "--delay-ms", "500", "--restore")
Start-Sleep -Seconds 2
$gotAr = if (Test-Path $boxAr) { Get-Content $boxAr -Raw -Encoding UTF8 } else { "" }
$lay = if (Test-Path "$boxAr.layout") { Get-Content "$boxAr.layout" -Raw } else { "?" }
$clipAfter = Get-Clipboard -Raw
Write-Host "keyboard: $lay  box: [$gotAr]  clipboard after: [$clipAfter]"
Stop-Process -Id $target.Id -ErrorAction SilentlyContinue
if ($got -like "*Hello H! Voice*") {
  # The desktop takes pastes (the English-keyboard paste above worked), so this one must too.
  if ($lay -notmatch '0401$') { Write-Host "FAIL: the test box did not get the Arabic keyboard ($lay)"; $fail = 1 }
  elseif ($gotAr -notlike "*Hello H! Voice*") { Write-Host "FAIL: with the Arabic keyboard on, the paste did not arrive"; $fail = 1 }
  elseif ($clipAfter -notlike "*النص القديم*") { Write-Host "FAIL: the clipboard did not get its old text back"; $fail = 1 }
  else { Write-Host "paste with Arabic keyboard ok" }
}

Write-Host "== the clipboard gets copied files and pictures back, not only text"
# Someone who copied a file or a screenshot and then dictates must still find
# it on the clipboard afterwards.
function ClipProbe($mode, $path, $out) {
  $a = @("-NoProfile", "-STA", "-File", "$PSScriptRoot\clip_probe.ps1", "-Mode", $mode)
  if ($path) { $a += @("-Path", $path) }
  if ($out) { $a += @("-Out", $out) }
  Start-Process -FilePath "powershell" -ArgumentList $a -Wait -WindowStyle Hidden | Out-Null
}
$keepFile = Join-Path $Out "copied-report.txt"
"a file the user copied" | Out-File $keepFile -Encoding UTF8
$probe = Join-Path $Out "clip-probe.txt"
$boxKeep = Join-Path $Out "box-keep.txt"
$target = Start-Process -FilePath "powershell" -ArgumentList "-NoProfile", "-STA", "-File", "$PSScriptRoot\paste_target.ps1", "-Out", $boxKeep -PassThru
Start-Sleep -Seconds 4
ClipProbe "set-files" $keepFile ""
$x = SelfTest "paste-keeps-files" @("paste", "--text", "x", "--delay-ms", "300", "--restore")
ClipProbe "get-files" "" $probe
$filesAfter = if (Test-Path $probe) { Get-Content $probe -Raw -Encoding UTF8 } else { "" }
ClipProbe "set-image" "" ""
$x = SelfTest "paste-keeps-image" @("paste", "--text", "x", "--delay-ms", "300", "--restore")
ClipProbe "get-image" "" $probe
$imageAfter = if (Test-Path $probe) { Get-Content $probe -Raw -Encoding UTF8 } else { "" }
Stop-Process -Id $target.Id -ErrorAction SilentlyContinue
Write-Host "files after: [$filesAfter]  picture after: [$imageAfter]"
if ($got -like "*Hello H! Voice*") {
  if ($filesAfter -notlike "*copied-report.txt*") { Write-Host "FAIL: a copied file was lost from the clipboard after a paste"; $fail = 1 }
  elseif ($imageAfter -ne "8x6") { Write-Host "FAIL: a copied picture was lost from the clipboard after a paste ($imageAfter)"; $fail = 1 }
  else { Write-Host "copied files and pictures kept ok" }
}

Write-Host "== start the app and keep it running 15 s"
$app = Start-Process -FilePath $exe.FullName -PassThru
Start-Sleep -Seconds 15
if ($app.HasExited) { Write-Host "FAIL: app exited with $($app.ExitCode)"; $fail = 1 } else { Write-Host "app running" }
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$b = [Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object Drawing.Bitmap $b.Width, $b.Height
[Drawing.Graphics]::FromImage($bmp).CopyFromScreen($b.Location, [Drawing.Point]::Empty, $b.Size)
$bmp.Save((Join-Path $Out "screen.png"))
Stop-Process -Id $app.Id -ErrorAction SilentlyContinue
exit $fail
