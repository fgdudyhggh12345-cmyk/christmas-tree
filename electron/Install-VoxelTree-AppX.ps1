$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$certificatePath = Join-Path $root 'VoxelTree-Local.cer'
$appx = Get-ChildItem -Path $root -Filter 'VoxelTree-NotificationListener-*.appx' |
  Sort-Object LastWriteTime -Descending |
  Select-Object -First 1

if (-not (Test-Path $certificatePath)) {
  throw "The signing certificate is missing: $certificatePath"
}
if (-not $appx) {
  throw 'No VoxelTree NotificationListener .appx package was found beside this script.'
}

Write-Host 'Installing VoxelTree signing certificate for the current Windows user...'
Import-Certificate -FilePath $certificatePath -CertStoreLocation 'Cert:\CurrentUser\TrustedPeople' | Out-Null

Write-Host 'Installing VoxelTree notification-listener package...'
Add-AppxPackage -Path $appx.FullName

Write-Host ''
Write-Host 'Installation finished. Launch VoxelTree NotificationListener from the Start menu.'
Write-Host 'On first run, allow access to Windows notifications when Windows asks.'
