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
