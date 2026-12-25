// Global "roast now" hotkey on Windows: a hidden PowerShell helper registers the hotkey with
// RegisterHotKey and pings the daemon when it is pressed. No native Node modules needed.
// The hotkey is an extra; FuckPilot never depends on anyone pressing it.
import { spawn } from 'node:child_process';

const MODS = { ALT: 0x1, CTRL: 0x2, CONTROL: 0x2, SHIFT: 0x4, WIN: 0x8 };

export function parseCombo(combo = 'Ctrl+Alt+Shift+F') {
  const parts = String(combo).toUpperCase().split('+').map((s) => s.trim()).filter(Boolean);
  let mods = 0;
  let vk = 0;
  for (const p of parts) {
    if (MODS[p] !== undefined) mods |= MODS[p];
    else if (/^[A-Z0-9]$/.test(p)) vk = p.charCodeAt(0);
    else if (/^F([1-9]|1[0-2])$/.test(p)) vk = 0x70 + Number(p.slice(1)) - 1;
  }
  if (!vk || !mods) return null;
  return { mods, vk };
}

function helperScript({ port, token, mods, vk, parentPid }) {
  return `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Diagnostics;
using System.Net.Http;
using System.Runtime.InteropServices;
using System.Threading;
public static class FpHotkey {
  [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr hWnd, int id, uint mods, uint vk);
  [DllImport("user32.dll")] static extern int GetMessage(out MSG m, IntPtr hWnd, uint a, uint b);
  [StructLayout(LayoutKind.Sequential)] struct MSG { public IntPtr hwnd; public uint message; public IntPtr wParam; public IntPtr lParam; public uint time; public int x; public int y; }
  public static int Run(int port, string token, uint mods, uint vk, int parentPid) {
    var watch = new Thread(() => { while (true) { Thread.Sleep(5000); try { var p = Process.GetProcessById(parentPid); if (p.HasExited) Environment.Exit(0); } catch { Environment.Exit(0); } } });
    watch.IsBackground = true; watch.Start();
    if (!RegisterHotKey(IntPtr.Zero, 1, mods | 0x4000, vk)) return 3;
    var http = new HttpClient(); http.Timeout = TimeSpan.FromSeconds(120);
    MSG msg;
    while (GetMessage(out msg, IntPtr.Zero, 0, 0) > 0) {
      if (msg.message == 0x0312) {
        try {
          var req = new HttpRequestMessage(HttpMethod.Post, "http://127.0.0.1:" + port + "/api/roast-now");
          req.Headers.Add("x-fuckpilot-token", token);
          req.Content = new StringContent("{}", System.Text.Encoding.UTF8, "application/json");
          http.SendAsync(req);
        } catch { }
      }
    }
    return 0;
  }
}
"@ -ReferencedAssemblies System.Net.Http
exit [FpHotkey]::Run(${port}, '${token}', ${mods}, ${vk}, ${parentPid})
`;
}

export function startHotkey({ port, token, combo, log = () => {} }) {
  const parsed = parseCombo(combo);
  if (!parsed) {
    log(`hotkey: cannot parse combo "${combo}"`);
    return null;
  }
  if (!/^[a-f0-9]+$/i.test(token)) return null;
  const script = helperScript({ port, token, ...parsed, parentPid: process.pid });
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  let child;
  try {
    child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded], {
      windowsHide: true,
      stdio: 'ignore',
      detached: false,
    });
  } catch (err) {
    // refused by Windows or by security software: no hotkey, but everything else works
    log(`hotkey helper refused: ${err.message}`);
    return null;
  }
  child.on('exit', (code) => {
    if (code === 3) log(`hotkey: ${combo} is already taken by another program`);
    else if (code) log(`hotkey helper exited with ${code}`);
  });
  child.on('error', (err) => log(`hotkey helper failed: ${err.message}`));
  log(`hotkey: ${combo} registered via helper pid ${child.pid}`);
  return { stop: () => { try { child.kill(); } catch {} }, pid: child.pid };
}
