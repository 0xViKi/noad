<#
  Installs NoAd Full (ADR-0012) on Windows through Chromium-family enterprise
  policy: copies the signed CRX to %ProgramData%\NoAd\Full, writes a local
  update manifest there, and adds a force-install entry for each browser.

    powershell -ExecutionPolicy Bypass -File install-windows.ps1 [-Uninstall] [-Browser chrome,edge,...] [-Force]

  UNVERIFIED: not yet tested on a Windows machine.

  Chrome, Edge and Brave install force-listed extensions from outside their
  stores only on machines joined to an Active Directory domain or enrolled in
  MDM. On a home PC the policy shows in chrome://policy but the extension is
  blocked. The script stops on such a machine unless -Force is given.
  Run from the directory holding noad-full.crx, extension-id.txt, version.txt,
  in an elevated (Administrator) PowerShell.
#>
[CmdletBinding()]
param(
  [switch]$Uninstall,
  [ValidateSet('chrome', 'chromium', 'edge', 'brave', 'vivaldi')]
  [string[]]$Browser = @('chrome', 'chromium', 'edge', 'brave', 'vivaldi'),
  [switch]$Force
)
$ErrorActionPreference = 'Stop'

$PolicyRoots = @{
  chrome   = 'HKLM:\SOFTWARE\Policies\Google\Chrome'
  chromium = 'HKLM:\SOFTWARE\Policies\Chromium'
  edge     = 'HKLM:\SOFTWARE\Policies\Microsoft\Edge'
  brave    = 'HKLM:\SOFTWARE\Policies\BraveSoftware\Brave'
  vivaldi  = 'HKLM:\SOFTWARE\Policies\Vivaldi'
}
$Prefix = Join-Path $env:ProgramData 'NoAd\Full'
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path

$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw 'Run this from an elevated (Administrator) PowerShell: the policies are machine-wide.'
}

# Removes our value from a browser's force-install list, wherever it sits.
function Remove-NoAdEntry([string]$Key, [string]$Id) {
  if (-not (Test-Path $Key)) { return }
  $item = Get-Item $Key
  foreach ($name in $item.GetValueNames()) {
    if ([string]$item.GetValue($name) -like "$Id;*") {
      Remove-ItemProperty -Path $Key -Name $name
      Write-Host "removed $Key\$name"
    }
  }
}

if ($Uninstall) {
  $idFile = Join-Path $Prefix 'extension-id.txt'
  if (Test-Path $idFile) {
    $id = (Get-Content $idFile -Raw).Trim()
    foreach ($b in $PolicyRoots.Keys) { Remove-NoAdEntry "$($PolicyRoots[$b])\ExtensionInstallForcelist" $id }
  }
  if (Test-Path $Prefix) { Remove-Item -Recurse -Force $Prefix }
  Write-Host 'NoAd Full uninstalled. Restart the browsers.'
  exit 0
}

foreach ($f in 'noad-full.crx', 'extension-id.txt', 'version.txt') {
  if (-not (Test-Path (Join-Path $Here $f))) { throw "$f is missing: run this from the packaged artifacts\noad-full directory." }
}
$id = (Get-Content (Join-Path $Here 'extension-id.txt') -Raw).Trim()
$version = (Get-Content (Join-Path $Here 'version.txt') -Raw).Trim()
if ($id -notmatch '^[a-p]{32}$') { throw 'extension-id.txt does not hold an extension id.' }
if ($version -notmatch '^\d+(\.\d+){0,3}$') { throw 'version.txt does not hold a version.' }

$domainJoined = (Get-CimInstance Win32_ComputerSystem).PartOfDomain
$mdm = @(Get-ChildItem 'HKLM:\SOFTWARE\Microsoft\Enrollments' -ErrorAction SilentlyContinue |
    Where-Object { $_.GetValue('ProviderID') }).Count -gt 0
if (-not ($domainJoined -or $mdm)) {
  $msg = 'This PC is neither domain-joined nor MDM-enrolled, so the browsers will refuse the extension ' +
    '(see docs/INSTALL_FULL.md). Use NoAd Standard or Firefox instead, or re-run with -Force to write the policy anyway.'
  if (-not $Force) { throw $msg }
  Write-Warning $msg
}

New-Item -ItemType Directory -Force -Path $Prefix | Out-Null
Copy-Item -Force (Join-Path $Here 'noad-full.crx') (Join-Path $Prefix 'noad-full.crx')
Copy-Item -Force (Join-Path $Here 'extension-id.txt') (Join-Path $Prefix 'extension-id.txt')
$base = ([Uri](Join-Path $Prefix '\')).AbsoluteUri
$xml = @"
<?xml version='1.0' encoding='UTF-8'?>
<gupdate xmlns='http://www.google.com/update2/response' protocol='2.0'>
  <app appid='$id'>
    <updatecheck codebase='${base}noad-full.crx' version='$version' />
  </app>
</gupdate>
"@
Set-Content -Path (Join-Path $Prefix 'updates.xml') -Value $xml -Encoding ASCII
$entry = "$id;${base}updates.xml"

foreach ($b in $Browser) {
  $key = "$($PolicyRoots[$b])\ExtensionInstallForcelist"
  Remove-NoAdEntry $key $id
  if (-not (Test-Path $key)) { New-Item -Force -Path $key | Out-Null }
  # Entries are numbered values; take the first free number so existing ones stay.
  $used = (Get-Item $key).GetValueNames()
  $n = 1
  while ($used -contains [string]$n) { $n++ }
  New-ItemProperty -Path $key -Name ([string]$n) -Value $entry -PropertyType String -Force | Out-Null
  Write-Host "${b}: $key\$n = $entry"
}

Write-Host "NoAd Full $version ($id) installed to $Prefix."
Write-Host 'Restart the browser, then check chrome://policy (edge://policy, brave://policy) and the extensions page.'
