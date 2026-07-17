const { execFile } = require('child_process');

const CHECK_INTERVAL_MS = 15_000;
const FULLSCREEN_CHECK_SCRIPT = `
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class TABreakWindowCheck {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct MONITORINFO {
    public int Size; public RECT Monitor; public RECT Work; public uint Flags;
  }
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
  [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr hWnd, uint flags);
  [DllImport("user32.dll")] public static extern bool GetMonitorInfo(IntPtr monitor, ref MONITORINFO info);
}
'@
$window = [TABreakWindowCheck]::GetForegroundWindow()
$rect = New-Object TABreakWindowCheck+RECT
$monitorInfo = New-Object TABreakWindowCheck+MONITORINFO
$monitorInfo.Size = [Runtime.InteropServices.Marshal]::SizeOf($monitorInfo)
$monitor = [TABreakWindowCheck]::MonitorFromWindow($window, 2)
if ([TABreakWindowCheck]::GetWindowRect($window, [ref]$rect) -and [TABreakWindowCheck]::GetMonitorInfo($monitor, [ref]$monitorInfo)) {
  $isFullscreen = $rect.Left -le $monitorInfo.Monitor.Left -and $rect.Top -le $monitorInfo.Monitor.Top -and $rect.Right -ge $monitorInfo.Monitor.Right -and $rect.Bottom -ge $monitorInfo.Monitor.Bottom
  Write-Output $isFullscreen
}
`;

function isFullscreenAppActive() {
  if (process.platform !== 'win32') return Promise.resolve(false);
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', FULLSCREEN_CHECK_SCRIPT],
      { timeout: 4_000, windowsHide: true },
      (error, stdout) => resolve(!error && stdout.trim().toLowerCase() === 'true')
    );
  });
}

class InterruptionPolicy {
  constructor({ isMeetingActive, isFullscreenActive = isFullscreenAppActive, checkIntervalMs = CHECK_INTERVAL_MS }) {
    this.isMeetingActive = isMeetingActive;
    this.isFullscreenActive = isFullscreenActive;
    this.checkIntervalMs = checkIntervalMs;
    this.timeoutId = null;
    this.generation = 0;
  }

  cancel() {
    this.generation += 1;
    clearTimeout(this.timeoutId);
    this.timeoutId = null;
  }

  waitUntilReady(getSettings, onReady) {
    this.cancel();
    const generation = this.generation;

    const check = async () => {
      if (generation !== this.generation) return;
      const settings = getSettings();
      const [fullscreen, meeting] = await Promise.all([
        settings.autoSilenceFullscreen ? this.isFullscreenActive() : false,
        settings.quietDuringMeetings ? this.isMeetingActive(settings) : false,
      ]);
      if (generation !== this.generation) return;
      if (fullscreen || meeting) {
        this.timeoutId = setTimeout(check, this.checkIntervalMs);
        return;
      }
      onReady();
    };

    check();
  }
}

module.exports = { InterruptionPolicy, isFullscreenAppActive };
