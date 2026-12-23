# FuckPilot installer for Windows.
#   irm https://raw.githubusercontent.com/DomingoUnizar/FuckPilot/main/scripts/install.ps1 | iex
# Downloads the latest source, wires every AI agent it finds, starts the background daemon and asks for
# your DeepSeek API key once. Undo with: fuckpilot uninstall
#
# Optional environment variables:
#   FUCKPILOT_REPO          owner/name on GitHub (default DomingoUnizar/FuckPilot)
#   FUCKPILOT_REF           branch or tag (default main)
#   FUCKPILOT_SOURCE        install from a local folder instead of downloading
#   FUCKPILOT_INSTALL_ARGS  extra flags for `fuckpilot install`, e.g. "--no-autostart"
#   FUCKPILOT_NO_PATH       set to 1 to leave PATH alone
#   FUCKPILOT_UI_LANG       override UI locale (zh | en | es-ES | es-419)
#
# Keep this file plain ASCII and write other characters as \uXXXX. With a byte order mark, `irm | iex` greets people with
# an error, because PowerShell takes the mark for a command. Without one, PowerShell 5.1 garbles a saved copy.
$ErrorActionPreference = 'Stop'
$Repo = if ($env:FUCKPILOT_REPO) { $env:FUCKPILOT_REPO } else { 'DomingoUnizar/FuckPilot' }
$Ref = if ($env:FUCKPILOT_REF) { $env:FUCKPILOT_REF } else { 'main' }

function Resolve-FuckPilotUiLocale {
  param([string[]]$Tags)
  if (-not $Tags) {
    $Tags = @(
      $env:FUCKPILOT_UI_LANG,
      (Get-UICulture).Name,
      (Get-Culture).Name
    )
  }
  foreach ($raw in $Tags) {
    if ([string]::IsNullOrWhiteSpace($raw)) { continue }
    $tag = ($raw.Trim() -split '[.@]')[0].Replace('_', '-').ToLowerInvariant()
    if (-not $tag -or $tag -eq 'c' -or $tag -eq 'posix') { continue }
    if ($tag -eq 'zh' -or $tag.StartsWith('zh-')) { return 'zh' }
    if ($tag -eq 'en' -or $tag.StartsWith('en-')) { return 'en' }
    if ($tag -eq 'es' -or $tag -eq 'es-es' -or $tag -eq 'ca' -or $tag.StartsWith('ca-') -or $tag -eq 'gl' -or $tag.StartsWith('gl-') -or $tag -eq 'eu' -or $tag.StartsWith('eu-')) { return 'es-ES' }
    if ($tag.StartsWith('es-')) { return 'es-419' }
  }
  return 'en'
}

$UiLocale = Resolve-FuckPilotUiLocale

$Messages = switch ($UiLocale) {
  'zh' {
    @{
      Banner1 = '  FuckPilot  -  \u81ea\u52a8\u5316\u4e00\u5207\uff0c\u5305\u62ec\u4f60\u7684\u6124\u6012\u3002'
      Banner2 = '               \u4f60\u8d1f\u8d23\u63d0\u9700\u6c42\uff0cAI \u8d1f\u8d23\u6389\u94fe\u5b50\uff0c\u5269\u4e0b\u7684\u4ea4\u7ed9\u6211\u4eec\u3002'
      NeedNode = 'FuckPilot \u9700\u8981 Node.js 20 \u6216\u66f4\u9ad8\u7248\u672c\u3002'
      InstallNodePrompt = '\u73b0\u5728\u7528 winget \u5b89\u88c5 Node.js LTS \u5417\uff1f[Y/n]'
      InstallNodeHelp = '\u8bf7\u5148\u4ece https://nodejs.org \u5b89\u88c5 Node.js 20+\uff0c\u7136\u540e\u518d\u8fd0\u884c\u672c\u811a\u672c\u3002'
      Downloading = "\u6b63\u5728\u4e0b\u8f7d $Repo@$Ref ..."
      DownloadFailed = '\u4e0b\u8f7d FuckPilot \u5931\u8d25\uff0c\u8bf7\u68c0\u67e5\u7f51\u7edc\u6216\u4ee3\u7406\u540e\u91cd\u8bd5'
      InstallFailed = 'fuckpilot install \u6267\u884c\u5931\u8d25'
      AddedPath = '\u5df2\u5c06 {0} \u52a0\u5165\u7528\u6237 PATH\uff08\u65b0\u5f00\u7ec8\u7aef\u751f\u6548\uff09\u3002'
    }
  }
  'es-ES' {
    @{
      Banner1 = '  FuckPilot  -  Automatiza todo. Incluso tu rabia.'
      Banner2 = '               T\u00fa programas. La IA mete la pata. Nosotros hacemos el resto.'
      NeedNode = 'FuckPilot necesita Node.js 20 o superior.'
      InstallNodePrompt = '\u00bfInstalar Node.js LTS con winget ahora? [S/n]'
      InstallNodeHelp = 'Instala Node.js 20+ desde https://nodejs.org y vuelve a ejecutarlo.'
      Downloading = "Descargando $Repo@$Ref ..."
      DownloadFailed = 'No se pudo descargar FuckPilot. Revisa la conexi\u00f3n o el proxy e int\u00e9ntalo de nuevo.'
      InstallFailed = 'fuckpilot install ha petado'
      AddedPath = 'Se ha a\u00f1adido {0} a tu PATH (las terminales nuevas lo cargar\u00e1n).'
    }
  }
  'es-419' {
    @{
      Banner1 = '  FuckPilot  -  Automatiza todo. Incluso tu rabia.'
      Banner2 = '               T\u00fa programas. La IA mete la pata. Nosotros hacemos el resto.'
      NeedNode = 'FuckPilot necesita Node.js 20 o superior.'
      InstallNodePrompt = '\u00bfInstalar Node.js LTS con winget ahora? [S/n]'
      InstallNodeHelp = 'Instala Node.js 20+ desde https://nodejs.org y vuelve a ejecutarlo.'
      Downloading = "Descargando $Repo@$Ref ..."
      DownloadFailed = 'No se pudo descargar FuckPilot. Revisa la conexi\u00f3n o el proxy e int\u00e9ntalo de nuevo.'
      InstallFailed = 'fuckpilot install fall\u00f3'
      AddedPath = 'Se agreg\u00f3 {0} a tu PATH (las terminales nuevas lo cargar\u00e1n).'
    }
  }
  default {
    @{
      Banner1 = '  FuckPilot  -  Automate everything. Even your rage.'
      Banner2 = '               You code. AI fucks up. We handle the rest.'
      NeedNode = 'FuckPilot needs Node.js 20 or newer.'
      InstallNodePrompt = 'Install Node.js LTS with winget now? [Y/n]'
      InstallNodeHelp = 'Install Node.js 20+ from https://nodejs.org, then run this again.'
      Downloading = "Downloading $Repo@$Ref ..."
      DownloadFailed = 'Could not download FuckPilot. Check your network or proxy and try again.'
      InstallFailed = 'fuckpilot install failed'
      AddedPath = 'Added {0} to your PATH (new terminals pick it up).'
    }
  }
}
foreach ($name in @($Messages.Keys)) { $Messages[$name] = [regex]::Unescape($Messages[$name]) }

function Test-Node {
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if (-not $cmd) { return $false }
  try { return [int](& node -p "process.versions.node.split('.')[0]") -ge 20 } catch { return $false }
}

Write-Host ''
Write-Host $Messages.Banner1 -ForegroundColor Red
Write-Host $Messages.Banner2 -ForegroundColor DarkGray
Write-Host ''

if (-not (Test-Node)) {
  Write-Host $Messages.NeedNode
  if (Get-Command winget -ErrorAction SilentlyContinue) {
    $answer = Read-Host $Messages.InstallNodePrompt
    if ($answer -notmatch '^[nN]') {
      winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements
      $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
    }
  }
  if (-not (Test-Node)) { throw $Messages.InstallNodeHelp }
}

$tmp = $null
try {
  if ($env:FUCKPILOT_SOURCE) {
    $srcDir = (Resolve-Path $env:FUCKPILOT_SOURCE).Path
  } else {
    $tmp = Join-Path ([IO.Path]::GetTempPath()) ('fuckpilot-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $tmp | Out-Null
    $zip = Join-Path $tmp 'source.zip'
    Write-Host $Messages.Downloading
    $downloaded = $false
    $lastDownloadError = $null
    foreach ($refPath in @("refs/heads/$Ref", "refs/tags/$Ref")) {
      try {
        Invoke-WebRequest -Uri "https://codeload.github.com/$Repo/zip/$refPath" -OutFile $zip -UseBasicParsing
        $downloaded = $true
        break
      } catch {
        $lastDownloadError = $_
      }
    }
    if (-not $downloaded) {
      throw "$($Messages.DownloadFailed) ($($lastDownloadError.Exception.Message))"
    }
    Expand-Archive -Path $zip -DestinationPath $tmp
    $srcDir = (Get-ChildItem -Path $tmp -Directory | Select-Object -First 1).FullName
  }
  $extra = if ($env:FUCKPILOT_INSTALL_ARGS) { $env:FUCKPILOT_INSTALL_ARGS -split '\s+' | Where-Object { $_ } } else { @() }
  & node (Join-Path $srcDir 'bin\fuckpilot.mjs') install @extra
  if ($LASTEXITCODE) { throw "$($Messages.InstallFailed) ($LASTEXITCODE)" }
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
    Write-Host ($Messages.AddedPath -f $bin)
  }
  # make `fuckpilot` usable right away in this window, even if PATH was already saved by an earlier install
  if (($env:Path -split ';') -notcontains $bin) { $env:Path += ';' + $bin }
}
