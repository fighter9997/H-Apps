# A text box in its own window that saves what it receives, for checking
# that H! Voice's paste reaches another Windows app.
param([string]$Out)
Add-Type -AssemblyName System.Windows.Forms
$f = New-Object Windows.Forms.Form
$f.Text = "paste-target"
$f.Width = 600; $f.Height = 160; $f.TopMost = $true
$t = New-Object Windows.Forms.TextBox
$t.Multiline = $true; $t.Dock = "Fill"; $t.Font = New-Object Drawing.Font("Segoe UI", 14)
$f.Controls.Add($t)
$timer = New-Object Windows.Forms.Timer
$timer.Interval = 200
$timer.add_Tick({ [IO.File]::WriteAllText($Out, $t.Text, [Text.Encoding]::UTF8) })
$timer.Start()
$f.add_Shown({ $f.Activate(); $t.Focus() })
[Windows.Forms.Application]::Run($f)
