# Runs the Windows one-liner exactly the way users do (script text piped into Invoke-Expression), against a
# clean export of the repo and throwaway agent folders, so nothing on this machine is touched.
#   powershell -NoProfile -File test/e2e/install-oneliner.ps1
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$root = Join-Path ([IO.Path]::GetTempPath()) ('fp-oneliner-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Path $root | Out-Null
try {
  # what users download: the committed tree, nothing else
  $zip = Join-Path $root 'src.zip'
  git -C $repo archive --format=zip --prefix=fuckpilot-main/ -o $zip HEAD
  Expand-Archive -Path $zip -DestinationPath $root
  $src = Join-Path $root 'fuckpilot-main'

  foreach ($d in 'fp', 'claude', 'codex', 'gemini\antigravity', 'gemini\config') { New-Item -ItemType Directory -Force -Path (Join-Path $root $d) | Out-Null }
  '{"theme":"dark"}' | Set-Content -Encoding ascii (Join-Path $root 'claude\settings.json')
  $env:FUCKPILOT_HOME = Join-Path $root 'fp'
  $env:CLAUDE_CONFIG_DIR = Join-Path $root 'claude'
  $env:CODEX_HOME = Join-Path $root 'codex'
  $env:FUCKPILOT_CODEX_PROGRAM = Join-Path $repo 'test\fake-codex.mjs'
  $env:FUCKPILOT_GEMINI_DIR = Join-Path $root 'gemini'
  $env:FUCKPILOT_CURSOR_DIR = Join-Path $root 'cursor'
  $env:FUCKPILOT_SOURCE = $src
  $env:FUCKPILOT_INSTALL_ARGS = '--no-autostart --no-start --no-key-prompt'
  $env:FUCKPILOT_NO_PATH = '1'

  # every byte, like irm: Get-Content would drop a byte order mark, and with it the error users get to see
  [Text.Encoding]::UTF8.GetString([IO.File]::ReadAllBytes((Join-Path $src 'scripts\install.ps1'))) | Invoke-Expression

  $checks = [ordered]@{
    'app copied'                 = Test-Path (Join-Path $root 'fp\app\bin\fuckpilot.mjs')
    'persona prompt deployed'    = Test-Path (Join-Path $root 'fp\prompts\*.md')
    'Claude Code hooks written'  = (Get-Content -Raw (Join-Path $root 'claude\settings.json')) -match 'hook claude-code'
    'Claude settings kept'       = (Get-Content -Raw (Join-Path $root 'claude\settings.json')) -match '"theme"'
    'Codex hooks written'        = (Get-Content -Raw (Join-Path $root 'codex\hooks.json')) -match 'hook codex'
    'Codex allows them'          = @(Select-String -Path (Join-Path $root 'codex\config.toml') -Pattern '^trusted_hash').Count -eq 3
    'Antigravity hook written'   = (Get-Content -Raw (Join-Path $root 'gemini\config\hooks.json')) -match 'hook antigravity'
    'fuckpilot command shim'     = Test-Path (Join-Path $root 'fp\bin\fuckpilot.cmd')
  }
  # the shim works and reports the wiring
  $status = & (Join-Path $root 'fp\bin\fuckpilot.cmd') status 2>&1 | Out-String
  $checks['shim runs status'] = $status -match 'Claude Code'
  $failed = 0
  foreach ($k in $checks.Keys) { if ($checks[$k]) { "  PASS $k" } else { "  FAIL $k"; $failed++ } }
  if ($failed) { exit 1 } else { 'one-liner install: all checks passed' }
} finally {
  Remove-Item -Recurse -Force $root -ErrorAction SilentlyContinue
}
