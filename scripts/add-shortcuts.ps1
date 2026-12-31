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
  # Only one Kairos answers to the name: another build's bin folder would come first and keep running the old version.
  $others = @($path -split ';' | Where-Object { $_ } | Where-Object {
    $folder = [Environment]::ExpandEnvironmentVariables($_).TrimEnd('\')
    $folder -ne $bin -and (Test-Path -LiteralPath (Join-Path $folder 'kairos.cmd') -ErrorAction SilentlyContinue)
  })
  $kept = @($path -split ';' | Where-Object { $_ -and $others -notcontains $_ })
  if ($others.Count -or ($kept | ForEach-Object { $_.TrimEnd('\') }) -notcontains $bin) {
    if (($kept | ForEach-Object { $_.TrimEnd('\') }) -notcontains $bin) { $kept += $bin }
    $key.SetValue('Path', ($kept -join ';'), 'ExpandString')
    [Environment]::SetEnvironmentVariable('KAIROS_PATH_REFRESH', $null, 'User')   # tells running programs the environment changed
    foreach ($other in $others) { Write-Host "Took the other build's kairos command off the PATH ($other)." }
    Write-Host "Added the kairos command ($bin). Open a new terminal to use it."
  } else { Write-Host 'The kairos command is already there.' }
  $key.Close()
}
