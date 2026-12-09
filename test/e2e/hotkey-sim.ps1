# Simulates the OS delivering the FuckPilot hotkey: posts WM_HOTKEY to the helper's message loop.
# No keyboard or mouse input is synthesized; this only exercises helper -> daemon -> roast-now.
param([int]$HelperPid)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class FpPost {
  [DllImport("user32.dll", SetLastError = true)] public static extern bool PostThreadMessage(uint threadId, uint msg, IntPtr wParam, IntPtr lParam);
}
"@
$proc = Get-Process -Id $HelperPid
$posted = 0
foreach ($t in $proc.Threads) {
  # WM_HOTKEY = 0x0312, hotkey id 1. Threads without a message queue refuse it; the helper's loop thread takes it.
  if ([FpPost]::PostThreadMessage([uint32]$t.Id, 0x0312, [IntPtr]1, [IntPtr]0)) { $posted++ }
}
"posted WM_HOTKEY to $posted thread(s) with a message queue"
if (-not $posted) { throw 'no thread accepted the message' }
