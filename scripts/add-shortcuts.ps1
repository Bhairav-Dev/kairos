<#
Puts Kairos on the desktop and in the Start menu (current user only; no administrator rights needed).

  pwsh -File scripts\add-shortcuts.ps1 [-AppDir <folder of Kairos.exe>]

Run it from a normal terminal: a packaged app that starts it for you may have its Start menu writes redirected.
#>
param([string]$AppDir = "$env:USERPROFILE\Documents\Kairos-App")
$ErrorActionPreference = 'Stop'
$exe = Join-Path $AppDir 'Kairos.exe'
if (-not (Test-Path -LiteralPath $exe)) { throw "Kairos.exe is not in $AppDir. Build it first: pwsh -File scripts\build-desktop.ps1" }
$shell = New-Object -ComObject WScript.Shell
foreach ($place in 'Desktop', 'Programs') {
  $file = Join-Path ([Environment]::GetFolderPath($place)) 'Kairos.lnk'
  $link = $shell.CreateShortcut($file)
  $link.TargetPath = $exe
  $link.WorkingDirectory = $AppDir
  $link.IconLocation = "$exe,0"
  $link.Description = 'Kairos: your local AI agent'
  $link.Save()
  $check = $shell.CreateShortcut($file)
  if ($check.TargetPath -ne $exe) { throw "The shortcut was not saved: $file" }
  Write-Host "Added $file"
}
