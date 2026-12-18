<#
Puts Kairos on the desktop and in the Start menu, and the `kairos` command in the terminal (current user only; no
administrator rights needed). -NoCommand leaves the PATH alone.

  pwsh -File scripts\add-shortcuts.ps1 [-AppDir <folder of Kairos.exe>] [-NoCommand]

Run it from a normal terminal: a packaged app that starts it for you may have its Start menu writes redirected.
#>
param([string]$AppDir = "$env:USERPROFILE\Documents\Kairos-App", [switch]$NoCommand)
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

$bin = Join-Path $AppDir 'bin'
if (-not $NoCommand -and (Test-Path -LiteralPath (Join-Path $bin 'kairos.cmd'))) {
  # the raw value, so entries such as %USERPROFILE%\... stay as they were written
  $key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)
  $path = [string]$key.GetValue('Path', '', 'DoNotExpandEnvironmentNames')
  if (($path -split ';' | ForEach-Object { $_.TrimEnd('\') }) -notcontains $bin) {
    $key.SetValue('Path', ((@($path.TrimEnd(';')) + $bin | Where-Object { $_ }) -join ';'), 'ExpandString')
    [Environment]::SetEnvironmentVariable('KAIROS_PATH_REFRESH', $null, 'User')   # tells running programs the environment changed
    Write-Host "Added the kairos command ($bin). Open a new terminal to use it."
  } else { Write-Host 'The kairos command is already there.' }
  $key.Close()
}
