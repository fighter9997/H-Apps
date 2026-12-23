# A text box in its own window that saves what it receives, for checking
# that H! Voice's paste reaches another Windows app.
# -Layout 00000401 makes the box's keyboard Arabic, as for most people in Iraq.
param([string]$Out, [string]$Layout = "")
Add-Type -AssemblyName System.Windows.Forms
Add-Type -Namespace HV -Name Kbd -MemberDefinition @'
[DllImport("user32.dll")] public static extern IntPtr LoadKeyboardLayout(string id, uint flags);
[DllImport("user32.dll")] public static extern IntPtr ActivateKeyboardLayout(IntPtr hkl, uint flags);
[DllImport("user32.dll")] public static extern IntPtr GetKeyboardLayout(uint thread);
'@
$hkl = [IntPtr]::Zero
if ($Layout) { $hkl = [HV.Kbd]::LoadKeyboardLayout($Layout, 1) }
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
$f.add_Shown({
  if ($Layout) { [void][HV.Kbd]::ActivateKeyboardLayout($hkl, 0) }
  $f.Activate(); $t.Focus()
  # Which keyboard the box really has, for the report.
  [IO.File]::WriteAllText("$Out.layout", ('{0:x8}' -f ([HV.Kbd]::GetKeyboardLayout(0).ToInt64() -band 0xffffffff)))
})
[Windows.Forms.Application]::Run($f)
