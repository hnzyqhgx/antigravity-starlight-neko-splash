const { app, BrowserWindow, ipcMain, screen, dialog, shell } = require('electron');
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');

const ROOT_DIR = path.resolve(__dirname, '..');
const ASSETS_DIR = path.join(ROOT_DIR, 'assets');
const PORTABLE_CONFIG_PATH = path.join(path.dirname(process.execPath), 'config.json');
const CONFIG_PATH = fs.existsSync(PORTABLE_CONFIG_PATH)
  ? PORTABLE_CONFIG_PATH
  : path.join(ROOT_DIR, 'config.json');
const TRACKER_EXE = path.join(ROOT_DIR, 'native', 'win-tracker.exe');

const LOCAL_APP_DATA = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
const ROAMING_APP_DATA = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');

const DEFAULT_CONFIG = {
  targetExe: path.join(LOCAL_APP_DATA, 'Programs', 'antigravity', 'Antigravity.exe'),
  targetArgs: ['--remote-debugging-port=0'],
  targetProcess: 'Antigravity',
  windowStatePath: path.join(ROAMING_APP_DATA, 'Antigravity', 'window_state.json'),
  userName: 'Starfarer',
  introVolume: 0.5,
  collapseSidebarOnStart: true
};

const isSmokeTest = process.argv.includes('--smoke-test');

if (!isSmokeTest) {
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
  }
}

let config = { ...DEFAULT_CONFIG };
let splashWin = null;
let trackerProc = null;
let spawnTimer = null;
let targetSpawned = false;
let initialIsMaximized = false;
let revealStarted = false;

let trackerState = {
  found: false,
  processAlive: false,
  minimized: false,
  maximized: false,
  x: 0,
  y: 0,
  w: 0,
  h: 0
};

function clamp(val, min, max, fallback) {
  if (!Number.isFinite(val)) return fallback;
  return Math.min(max, Math.max(min, val));
}

function expandEnvVars(str) {
  if (typeof str !== 'string') return '';
  return str.replace(/%([^%]+)%/g, (_, key) => process.env[key] || `%${key}%`);
}

function readJsonSafe(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  return JSON.parse(raw);
}

function saveConfigPatch(patch) {
  try {
    let current = {};
    if (fs.existsSync(CONFIG_PATH)) {
      current = readJsonSafe(CONFIG_PATH);
    }
    const merged = { ...DEFAULT_CONFIG, ...current, ...patch };
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(merged, null, 2) + '\n', 'utf8');
  } catch (err) {
    console.warn('[main] Failed to persist config.json:', err.message);
  }
}

function findShortcutTarget(dir, maxDepth = 2) {
  if (!dir || !fs.existsSync(dir) || maxDepth < 0) return '';
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      if (ent.isFile() && /^antigravity.*\.lnk$/i.test(ent.name)) {
        try {
          const link = shell.readShortcutLink(full);
          if (link && link.target && /antigravity\.exe$/i.test(link.target) && fs.existsSync(link.target)) {
            return link.target;
          }
        } catch {}
      }
    }
    if (maxDepth > 0) {
      for (const ent of entries) {
        if (ent.isDirectory()) {
          const nested = findShortcutTarget(path.join(dir, ent.name), maxDepth - 1);
          if (nested) return nested;
        }
      }
    }
  } catch {}
  return '';
}

function autoDetectTargetExe() {
  const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
  const programFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const publicDir = process.env.PUBLIC || 'C:\\Users\\Public';
  const programData = process.env.ProgramData || 'C:\\ProgramData';

  const candidates = [
    path.join(LOCAL_APP_DATA, 'Programs', 'antigravity', 'Antigravity.exe'),
    path.join(LOCAL_APP_DATA, 'Antigravity', 'Antigravity.exe'),
    path.join(programFiles, 'Antigravity', 'Antigravity.exe'),
    path.join(programFilesX86, 'Antigravity', 'Antigravity.exe'),
    'D:\\Programs\\Antigravity\\Antigravity.exe',
    'D:\\Antigravity\\Antigravity.exe'
  ];
  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p;
  }

  const shortcutDirs = [
    path.join(os.homedir(), 'Desktop'),
    'D:\\DeskTop',
    path.join(publicDir, 'Desktop'),
    path.join(ROAMING_APP_DATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    path.join(programData, 'Microsoft', 'Windows', 'Start Menu', 'Programs')
  ];
  for (const dir of shortcutDirs) {
    const target = findShortcutTarget(dir, 2);
    if (target) return target;
  }

  try {
    const whereOut = execFileSync('where.exe', ['Antigravity.exe'], { encoding: 'utf8', windowsHide: true }).trim();
    const first = whereOut.split(/\r?\n/).map((s) => s.trim()).find((s) => s && fs.existsSync(s));
    if (first) return first;
  } catch {}

  return '';
}

function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const parsed = readJsonSafe(CONFIG_PATH);
      config = { ...DEFAULT_CONFIG, ...parsed };
    } else {
      fs.writeFileSync(CONFIG_PATH, JSON.stringify(DEFAULT_CONFIG, null, 2), 'utf8');
    }
  } catch (err) {
    console.error('[main] Failed to load config.json, using defaults:', err);
    config = { ...DEFAULT_CONFIG };
  }
  config.targetExe = expandEnvVars(config.targetExe || '').trim() || DEFAULT_CONFIG.targetExe;
  if (!fs.existsSync(config.targetExe)) {
    const detected = autoDetectTargetExe();
    if (detected) {
      config.targetExe = detected;
      saveConfigPatch({ targetExe: detected });
    }
  }
  config.windowStatePath = expandEnvVars(config.windowStatePath || '').trim() || DEFAULT_CONFIG.windowStatePath;
  config.introVolume = clamp(Number(config.introVolume), 0, 1, DEFAULT_CONFIG.introVolume);
  if (typeof config.userName !== 'string' || !config.userName.trim()) {
    config.userName = 'Starfarer';
  } else {
    config.userName = config.userName.trim().slice(0, 32);
  }
  config.targetArgs = Array.isArray(config.targetArgs)
    ? config.targetArgs.filter((arg) => typeof arg === 'string' && arg.length > 0)
    : [...DEFAULT_CONFIG.targetArgs];
  config.collapseSidebarOnStart = config.collapseSidebarOnStart !== false;
}

function rectsIntersect(a, b) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function expandWindowedBounds(rect) {
  return {
    x: rect.x - 2,
    y: rect.y - 2,
    width: rect.width + 4,
    height: rect.height + 4
  };
}

function hasExistingTargetWindow() {
  return Boolean(trackerState.found || trackerState.minimized);
}

function resolveInitialWindowGeometry() {
  // 1) Warm start: check live Antigravity window rect first
  try {
    const raw = execFileSync(TRACKER_EXE, ['--find', config.targetProcess || 'Antigravity'], {
      encoding: 'utf8',
      windowsHide: true
    }).trim();
    if (raw) {
      const foundState = JSON.parse(raw);
      if (foundState.found && !foundState.minimized && foundState.w >= 350 && foundState.h >= 250) {
        const dipRect = screen.screenToDipRect(null, {
          x: foundState.x,
          y: foundState.y,
          width: foundState.w,
          height: foundState.h
        });
        const isMaximized = Boolean(foundState.maximized);
        return { bounds: isMaximized ? dipRect : expandWindowedBounds(dipRect), isMaximized, isWarmStart: true };
      }
    }
  } catch (err) {
    console.warn('[main] Live window lookup skipped:', err.message);
  }

  // 2) Cold start: read Antigravity's saved window_state.json
  try {
    if (config.windowStatePath && fs.existsSync(config.windowStatePath)) {
      const saved = JSON.parse(fs.readFileSync(config.windowStatePath, 'utf8'));
      const savedRect = {
        x: Math.round(Number(saved.x)),
        y: Math.round(Number(saved.y)),
        width: Math.round(Number(saved.width)),
        height: Math.round(Number(saved.height))
      };

      const validNums =
        Number.isFinite(savedRect.x) &&
        Number.isFinite(savedRect.y) &&
        Number.isFinite(savedRect.width) &&
        Number.isFinite(savedRect.height) &&
        savedRect.width >= 350 &&
        savedRect.height >= 250;

      if (validNums) {
        const display = screen.getDisplayMatching(savedRect);
        if (saved.isMaximized) {
          return { bounds: { ...display.workArea }, isMaximized: true, isWarmStart: false };
        }
        if (saved.isFullScreen) {
          return { bounds: { ...display.bounds }, isMaximized: true, isWarmStart: false };
        }
        const displays = screen.getAllDisplays();
        const visibleOnAny = displays.some((d) => rectsIntersect(savedRect, d.workArea));
        if (visibleOnAny) {
          return { bounds: expandWindowedBounds(savedRect), isMaximized: false, isWarmStart: false };
        }
      }
    }
  } catch (err) {
    console.warn('[main] Failed to parse window_state.json:', err.message);
  }

  // 3) Safe fallback: centered 82% of primary workArea
  const wa = screen.getPrimaryDisplay().workArea;
  const width = Math.round(wa.width * 0.82);
  const height = Math.round(wa.height * 0.82);
  return {
    bounds: {
      x: wa.x + Math.round((wa.width - width) / 2),
      y: wa.y + Math.round((wa.height - height) / 2),
      width,
      height
    },
    isMaximized: false,
    isWarmStart: false
  };
}

function sendTrackerCmd(cmd) {
  if (trackerProc && !trackerProc.killed && trackerProc.stdin && trackerProc.stdin.writable) {
    try {
      trackerProc.stdin.write(cmd + '\n');
    } catch {}
  }
}

function launchTargetExe() {
  if (targetSpawned) return;
  if (!config.targetExe || !fs.existsSync(config.targetExe)) {
    console.warn('[main] Target executable not found:', config.targetExe);
    return;
  }
  try {
    targetSpawned = true;
    const args = Array.isArray(config.targetArgs) ? config.targetArgs : [];
    const child = spawn(config.targetExe, args, {
      cwd: path.dirname(config.targetExe),
      detached: true,
      stdio: 'ignore',
      windowsHide: false
    });
    child.unref();
  } catch (err) {
    console.error('[main] Failed to launch Antigravity:', err);
  }
}

// 冷启动进入 Antigravity 后，校验前景窗口归属再安全发送一次 Ctrl+B 收起左侧边栏
function scheduleCollapseSidebarOnColdStart() {
  if (!config.collapseSidebarOnStart || !targetSpawned) return;
  const procName = String(config.targetProcess || 'Antigravity').replace(/[^A-Za-z0-9._-]/g, '');
  if (!procName) return;

  const psScript = [
    "$ErrorActionPreference = 'SilentlyContinue'",
    "Add-Type -TypeDefinition @'",
    'using System;',
    'using System.Runtime.InteropServices;',
    'public static class SidebarKeySender {',
    '  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();',
    '  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);',
    '  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);',
    '}',
    "'@",
    'for ($i = 0; $i -lt 45; $i++) {',
    '  $hwnd = [SidebarKeySender]::GetForegroundWindow()',
    '  if ($hwnd -ne [IntPtr]::Zero) {',
    '    [uint32]$fgPid = 0',
    '    [void][SidebarKeySender]::GetWindowThreadProcessId($hwnd, [ref]$fgPid)',
    '    if ($fgPid -gt 0) {',
    '      $p = Get-Process -Id $fgPid -ErrorAction SilentlyContinue',
    `      if ($p -and $p.ProcessName -ieq '${procName}') {`,
    '        Start-Sleep -Milliseconds 420',
    '        $hwnd2 = [SidebarKeySender]::GetForegroundWindow()',
    '        [uint32]$fgPid2 = 0',
    '        [void][SidebarKeySender]::GetWindowThreadProcessId($hwnd2, [ref]$fgPid2)',
    '        $p2 = if ($fgPid2 -gt 0) { Get-Process -Id $fgPid2 -ErrorAction SilentlyContinue } else { $null }',
    `        if ($p2 -and $p2.ProcessName -ieq '${procName}') {`,
    '          try {',
    '            [SidebarKeySender]::keybd_event(0x11, 0, 0, [UIntPtr]::Zero)',
    '            [SidebarKeySender]::keybd_event(0x42, 0, 0, [UIntPtr]::Zero)',
    '            Start-Sleep -Milliseconds 35',
    '            [SidebarKeySender]::keybd_event(0x42, 0, 2, [UIntPtr]::Zero)',
    '          } finally {',
    '            [SidebarKeySender]::keybd_event(0x11, 0, 2, [UIntPtr]::Zero)',
    '          }',
    '        }',
    '        break',
    '      }',
    '    }',
    '  }',
    '  Start-Sleep -Milliseconds 120',
    '}'
  ].join('\n');

  try {
    const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
    const helper = spawn(
      path.join(process.env.SystemRoot || 'C:\\Windows', 'System32\\WindowsPowerShell\\v1.0\\powershell.exe'),
      ['-NoProfile', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
      { detached: true, stdio: 'ignore', windowsHide: true }
    );
    helper.unref();
  } catch (err) {
    console.warn('[main] Failed to schedule sidebar collapse:', err.message);
  }
}

function startTracker(hwndDecimal, enableLiveSync) {
  if (!fs.existsSync(TRACKER_EXE)) return;

  trackerProc = spawn(TRACKER_EXE, [config.targetProcess || 'Antigravity', hwndDecimal], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true
  });

  const rl = readline.createInterface({ input: trackerProc.stdout });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const msg = JSON.parse(trimmed);
      if (msg.event === 'revealReady') return;

      trackerState = msg;
      if (enableLiveSync && msg.found && splashWin && !splashWin.isDestroyed()) {
        splashWin.webContents.send('window:mode', { isMaximized: Boolean(msg.maximized) });
      }
    } catch {}
  });

  trackerProc.stderr.on('data', (chunk) => {
    const msg = chunk.toString().trim();
    if (msg) console.error('[win-tracker]', msg);
  });

  trackerProc.on('exit', () => {
    trackerProc = null;
  });

  // 仅在热启动时实时同步窗口几何；冷启动期间保持初始精准几何，避免背后 Antigravity 初始化跳变导致闪烁
  if (enableLiveSync) {
    sendTrackerCmd('SYNC_ON');
  }
}

function createSplashWindow() {
  const { bounds, isMaximized, isWarmStart } = resolveInitialWindowGeometry();
  initialIsMaximized = isMaximized;

  splashWin = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    show: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });

  splashWin.setAlwaysOnTop(true, 'screen-saver');
  splashWin.loadFile(path.join(__dirname, 'overlay.html'));

  // 冷启动背后拉起 Antigravity 抢焦点时，仅静默维持置顶，不改变窗口尺寸或位置，避免透明画布闪烁
  splashWin.on('blur', () => {
    if (!revealStarted && splashWin && !splashWin.isDestroyed()) {
      splashWin.setAlwaysOnTop(true, 'screen-saver');
      splashWin.moveTop();
    }
  });

  const hwndDecimal = splashWin.getNativeWindowHandle().readBigUInt64LE(0).toString();
  startTracker(hwndDecimal, isWarmStart);

  // Cold start: launch Antigravity almost immediately behind the splash so it finishes loading in parallel
  spawnTimer = setTimeout(() => {
    if (!hasExistingTargetWindow() && !targetSpawned) {
      launchTargetExe();
    }
  }, 400);

  splashWin.on('closed', () => {
    splashWin = null;
  });
}

function runSmokeTest() {
  loadConfig();
  const required = [
    path.join(ASSETS_DIR, 'character_main.png'),
    path.join(ASSETS_DIR, 'character_meta.json'),
    path.join(ASSETS_DIR, 'charms', 'fish_top.png'),
    path.join(ASSETS_DIR, 'charms', 'star_top.png'),
    path.join(ASSETS_DIR, 'sfx_intro.wav'),
    path.join(ASSETS_DIR, 'sfx_transition.wav'),
    path.join(ASSETS_DIR, 'voice_1.mp3'),
    path.join(ASSETS_DIR, 'voice_2.mp3'),
    TRACKER_EXE,
    path.join(__dirname, 'overlay.html'),
    path.join(__dirname, 'overlay.css'),
    path.join(__dirname, 'overlay.js'),
    path.join(__dirname, 'preload.js')
  ];
  for (const p of required) {
    if (!fs.existsSync(p)) {
      throw new Error(`Missing required file: ${p}`);
    }
  }
  const checkOut = execFileSync(TRACKER_EXE, ['--check'], { encoding: 'utf8' }).trim();
  if (checkOut !== 'OK') {
    throw new Error(`Unexpected win-tracker --check output: ${checkOut}`);
  }
  const findOut = execFileSync(TRACKER_EXE, ['--find', config.targetProcess || 'Antigravity'], { encoding: 'utf8' }).trim();
  JSON.parse(findOut);
  resolveInitialWindowGeometry();

  console.log('SMOKE_TEST_OK');
  app.exit(0);
}

app.on('second-instance', () => {
  if (splashWin && !splashWin.isDestroyed()) {
    splashWin.focus();
  }
});

app.whenReady().then(() => {
  if (isSmokeTest) {
    runSmokeTest();
    return;
  }

  loadConfig();
  createSplashWindow();

  ipcMain.handle('splash:getInitialState', () => ({
    config,
    isMaximized: initialIsMaximized
  }));

  ipcMain.on('splash:prepareReveal', () => {
    revealStarted = true;
    if (spawnTimer) {
      clearTimeout(spawnTimer);
      spawnTimer = null;
    }
    if (!hasExistingTargetWindow() && !targetSpawned) {
      launchTargetExe();
    }
    if (splashWin && !splashWin.isDestroyed()) {
      splashWin.setIgnoreMouseEvents(true);
    }
    sendTrackerCmd('PREPARE_REVEAL');
  });

  ipcMain.on('splash:finished', () => {
    if (!hasExistingTargetWindow() && !targetSpawned && (!config.targetExe || !fs.existsSync(config.targetExe))) {
      if (splashWin && !splashWin.isDestroyed()) {
        splashWin.hide();
      }
      const picked = dialog.showOpenDialogSync({
        title: '未找到 Antigravity.exe，请手动选择程序路径',
        buttonLabel: '选择并启动',
        filters: [{ name: 'Antigravity 主程序', extensions: ['exe'] }],
        properties: ['openFile']
      });
      if (picked && picked[0] && fs.existsSync(picked[0])) {
        config.targetExe = picked[0];
        saveConfigPatch({ targetExe: picked[0] });
        launchTargetExe();
      }
    }
    scheduleCollapseSidebarOnColdStart();
    app.quit();
  });
});

app.on('before-quit', () => {
  if (spawnTimer) clearTimeout(spawnTimer);
  sendTrackerCmd('QUIT');
  if (trackerProc && !trackerProc.killed) {
    try { trackerProc.kill(); } catch {}
  }
});

app.on('window-all-closed', () => {
  if (!isSmokeTest) {
    app.quit();
  }
});
