# FuckPilot installer for Windows.
#   irm https://raw.githubusercontent.com/DomingoUnizar/fuckpilot/main/scripts/install.ps1 | iex
# Downloads the latest source, wires every AI agent it finds, starts the background daemon and asks for
# your DeepSeek API key once. Undo with: fuckpilot uninstall
#
# Optional environment variables:
#   FUCKPILOT_REPO          owner/name on GitHub (default DomingoUnizar/fuckpilot)
#   FUCKPILOT_REF           branch or tag (default main)
#   FUCKPILOT_SOURCE        install from a local folder instead of downloading
#   FUCKPILOT_INSTALL_ARGS  extra flags for `fuckpilot install`, e.g. "--no-autostart"
#   FUCKPILOT_NO_PATH       set to 1 to leave PATH alone
$ErrorActionPreference = 'Stop'
$Repo = if ($env:FUCKPILOT_REPO) { $env:FUCKPILOT_REPO } else { 'DomingoUnizar/fuckpilot' }
$Ref = if ($env:FUCKPILOT_REF) { $env:FUCKPILOT_REF } else { 'main' }

function Test-Node {
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if (-not $cmd) { return $false }
  try { return [int](& node -p "process.versions.node.split('.')[0]") -ge 20 } catch { return $false }
}

Write-Host ''
Write-Host '  FuckPilot  -  Automate everything. Even your rage.' -ForegroundColor Red
Write-Host '               You code. AI fucks up. We handle the rest.' -ForegroundColor DarkGray
Write-Host ''

if (-not (Test-Node)) {
  Write-Host 'FuckPilot needs Node.js 20 or newer.'
  if (Get-Command winget -ErrorAction SilentlyContinue) {
    $answer = Read-Host 'Install Node.js LTS with winget now? [Y/n]'
    if ($answer -notmatch '^[nN]') {
      winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements
      $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
    }
  }
  if (-not (Test-Node)) { throw 'Install Node.js 20+ from https://nodejs.org, then run this again.' }
}

$tmp = $null
try {
  if ($env:FUCKPILOT_SOURCE) {
    $srcDir = (Resolve-Path $env:FUCKPILOT_SOURCE).Path
  } else {
    $tmp = Join-Path ([IO.Path]::GetTempPath()) ('fuckpilot-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $tmp | Out-Null
    $zip = Join-Path $tmp 'source.zip'
    Write-Host "Downloading $Repo@$Ref ..."
    Invoke-WebRequest -Uri "https://codeload.github.com/$Repo/zip/refs/heads/$Ref" -OutFile $zip -UseBasicParsing
    Expand-Archive -Path $zip -DestinationPath $tmp
    $srcDir = (Get-ChildItem -Path $tmp -Directory | Select-Object -First 1).FullName
  }
  $extra = if ($env:FUCKPILOT_INSTALL_ARGS) { $env:FUCKPILOT_INSTALL_ARGS -split '\s+' | Where-Object { $_ } } else { @() }
  & node (Join-Path $srcDir 'bin\fuckpilot.mjs') install @extra
  if ($LASTEXITCODE) { throw "fuckpilot install failed ($LASTEXITCODE)" }
} finally {
  if ($tmp) { Remove-Item -Path $tmp -Recurse -Force -ErrorAction SilentlyContinue }
}

# put the `fuckpilot` command on the user PATH
if (-not $env:FUCKPILOT_NO_PATH) {
  $home_ = if ($env:FUCKPILOT_HOME) { $env:FUCKPILOT_HOME } else { Join-Path $env:USERPROFILE '.fuckpilot' }
  $bin = Join-Path $home_ 'bin'
  $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
  if (-not $userPath) { $userPath = '' }
  if (($userPath -split ';') -notcontains $bin) {
    [Environment]::SetEnvironmentVariable('Path', ($userPath.TrimEnd(';') + ';' + $bin).TrimStart(';'), 'User')
    $env:Path += ';' + $bin
    Write-Host "Added $bin to your PATH (new terminals pick it up)."
  }
}
