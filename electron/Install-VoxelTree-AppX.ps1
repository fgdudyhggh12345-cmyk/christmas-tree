$ErrorActionPreference = 'Stop'

$scriptDirectory = Split-Path -Parent $MyInvocation.MyCommand.Path
$parentDirectory = Split-Path -Parent $scriptDirectory
$searchDirectories = @(
  $scriptDirectory,
  (Join-Path $scriptDirectory 'release'),
  (Join-Path $parentDirectory 'release')
) | Select-Object -Unique

$certificatePath = $searchDirectories |
  ForEach-Object { Join-Path $_ 'VoxelTree-Local.cer' } |
  Where-Object { Test-Path $_ } |
  Select-Object -First 1

$appx = $searchDirectories |
  ForEach-Object { Get-ChildItem -Path $_ -Filter 'VoxelTree-NotificationListener-*.appx' -ErrorAction SilentlyContinue } |
  Sort-Object LastWriteTime -Descending |
  Select-Object -First 1

if (-not $certificatePath) {
  throw 'VoxelTree-Local.cer was not found. Keep the .cer file beside this script or in the extracted release folder.'
}
if (-not $appx) {
  throw 'No VoxelTree NotificationListener .appx package was found. Keep the .appx beside this script or in the extracted release folder.'
}

Write-Host 'Installing VoxelTree signing certificate for the current Windows user...'
Import-Certificate -FilePath $certificatePath -CertStoreLocation 'Cert:\CurrentUser\TrustedPeople' | Out-Null

Write-Host 'Installing VoxelTree notification-listener package...'
Add-AppxPackage -Path $appx.FullName

Write-Host ''
Write-Host 'Installation finished. Launch VoxelTree NotificationListener from the Start menu.'
Write-Host 'On first run, allow access to Windows notifications when Windows asks.'
