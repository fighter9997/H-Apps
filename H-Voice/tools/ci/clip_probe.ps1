# Puts a file or a picture on the Windows clipboard, or reports what is there,
# for checking that H! Voice puts back what the user had copied after a paste.
# Run with Windows PowerShell -STA (the clipboard needs it).
param([string]$Mode, [string]$Path = "", [string]$Out = "")
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
switch ($Mode) {
  "set-files" {
    $list = New-Object System.Collections.Specialized.StringCollection
    [void]$list.Add($Path)
    [Windows.Forms.Clipboard]::SetFileDropList($list)
  }
  "set-image" {
    $bmp = New-Object Drawing.Bitmap 8, 6
    for ($x = 0; $x -lt 8; $x++) { for ($y = 0; $y -lt 6; $y++) { $bmp.SetPixel($x, $y, [Drawing.Color]::FromArgb(255, 200, 30, 40)) } }
    [Windows.Forms.Clipboard]::SetImage($bmp)
  }
  "get-files" {
    $r = ([Windows.Forms.Clipboard]::GetFileDropList() | ForEach-Object { $_ }) -join "|"
    [IO.File]::WriteAllText($Out, $r, [Text.Encoding]::UTF8)
  }
  "get-image" {
    $img = [Windows.Forms.Clipboard]::GetImage()
    $r = if ($img) { "{0}x{1}" -f $img.Width, $img.Height } else { "none" }
    [IO.File]::WriteAllText($Out, $r, [Text.Encoding]::UTF8)
  }
}
