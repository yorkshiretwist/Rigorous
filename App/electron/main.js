// Electron main process: starts the audio engine, bridges it to the renderer, and owns files, settings and the window.
const { app, BrowserWindow, ipcMain, dialog, Menu, protocol, screen, shell } = require('electron');

// Linux: Chromium runs with its normal defaults (sandbox and GPU on), the same as the MIDI Toolbox app, which draws fine on the
// same machines. These are opt-in fallbacks for systems where that fails: RIGOROUS_NO_GPU=1 turns off GPU compositing, and
// RIGOROUS_NO_SANDBOX=1 (or --no-sandbox on the command line) is for systems that block the sandbox.
if (process.platform === 'linux') {
  if (process.env.RIGOROUS_NO_SANDBOX) app.commandLine.appendSwitch('no-sandbox');
  if (process.env.RIGOROUS_NO_GPU) app.disableHardwareAcceleration();
}
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const readline = require('node:readline');
const { spawn } = require('node:child_process');
const logs = require('./logs.js');
const tagfile = require('./tagfile.js');
const themes = require('./themes.js');

// the user's own themes (see themes.js): a proper address, so that a stylesheet can name a picture beside it
protocol.registerSchemesAsPrivileged([{ scheme: 'rigorous-theme', privileges: { standard: true, secure: true, corsEnabled: true } }]);

let win = null;
let engine = null;
let nextId = 1;
const pending = new Map();
let readyResolve;
const ready = new Promise((r) => { readyResolve = r; });
let themedResolve;
const themed = new Promise((r) => { themedResolve = r; });  // the page has put on the theme in use
let dirty = false;
let forceQuit = false;
let quitting = false;          // the app is closing: an engine that ends then is not a crash
let logStream = null;          // writes engine.log, with the time in front of each line (see logs.js)
let restartTimes = [];         // when the engine was last restarted after a crash, to stop a restart loop
const MAX_RESTARTS = 3;        // allowed within RESTART_WINDOW_MS
const RESTART_WINDOW_MS = 60000;
const crashFile = () => path.join(app.getPath('userData'), 'crash.json');
const recoveryFile = () => path.join(app.getPath('userData'), 'recovery.rigo');  // a copy of the open project for crash recovery

function enginePath() {
  if (process.env.RIGOROUS_ENGINE) return process.env.RIGOROUS_ENGINE;
  const exe = 'rigorous-engine' + (process.platform === 'win32' ? '.exe' : '');
  if (app.isPackaged) return path.join(process.resourcesPath, 'engine', exe);
  const built = [path.join('Release', exe), exe].map((p) => path.join(__dirname, '..', '..', 'Engine', 'build', p));
  return built.find((p) => fs.existsSync(p)) || built[0];
}

function uiIndex() {
  const packaged = path.join(__dirname, '..', 'ui', 'index.html');
  return fs.existsSync(packaged) ? packaged : path.join(__dirname, '..', '..', 'UI', 'index.html');
}

// What the engine said just before it died (which plugin it was running), or null. See Engine/src/crash.hpp.
function readCrashReport() {
  try {
    const r = JSON.parse(fs.readFileSync(crashFile(), 'utf8'));
    fs.rmSync(crashFile(), { force: true });
    return r;
  } catch { return null; }
}

function startEngine(restart) {
  const exe = enginePath();
  if (!logStream) {
    const dir = app.getPath('userData');
    logs.archive(dir, readSettings().logDays);
    const file = fs.createWriteStream(path.join(dir, 'engine.log'), { flags: 'w' });
    file.on('error', () => { /* a full or read-only disk: go on without a log */ });
    logStream = logs.lineWriter(file);
    logStream.write('[main] Rigorous ' + app.getVersion() + ' on ' + process.platform + ' ' + require('node:os').release() + '\n');
  } else logStream.write('[main] ' + (restart ? 'restarting' : 'starting') + ' the engine\n');
  try { fs.rmSync(crashFile(), { force: true }); } catch { /* ignore */ }
  if (!fs.existsSync(exe)) {
    dialog.showErrorBox('Rigorous', 'The audio engine was not found:\n' + exe);
    return;
  }
  engine = spawn(exe, [], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: { ...process.env, RIGOROUS_CRASH_FILE: crashFile() } });
  const me = engine;
  engine.stderr.setEncoding('utf8');
  engine.stderr.on('data', (d) => logStream.write(d, 'engine'));
  engine.stdin.on('error', () => { /* the engine has gone (EPIPE): the exit handler reports it */ });
  readline.createInterface({ input: engine.stdout }).on('line', (line) => {
    let m;
    try { m = JSON.parse(line); } catch { return; }
    if (m.event) {
      if (m.event === 'ready') {
        readyResolve(m.params);
        if (restart && win && !win.isDestroyed()) win.webContents.send('engine:event', 'engine.restarted', m.params);
      }
      if (win && !win.isDestroyed()) win.webContents.send('engine:event', m.event, m.params);
      return;
    }
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    if (m.error) p.reject(new Error(m.error)); else p.resolve(m.result);
  });
  engine.on('exit', (code, signal) => {
    if (engine !== me) return;
    logStream.flush();
    logStream.write('[main] engine exited with code ' + code + (signal ? ' (signal ' + signal + ')' : '') + '\n');
    for (const p of pending.values()) p.reject(new Error('The audio engine stopped'));
    pending.clear();
    engine = null;
    if (quitting) return;
    // An engine that ends by itself has crashed, usually inside a plugin. Say which (if it could tell), and start a new one: the page
    // rebuilds the project in it. Not more than MAX_RESTARTS times a minute, so a plugin that crashes at start-up cannot loop forever.
    const crash = readCrashReport();
    if (crash) logStream.write('[main] crash report: ' + JSON.stringify(crash) + '\n');
    const now = Date.now();
    restartTimes = restartTimes.filter((t) => now - t < RESTART_WINDOW_MS);
    const restarting = restartTimes.length < MAX_RESTARTS;
    if (win && !win.isDestroyed()) win.webContents.send('engine:event', 'engine.exit', { code, crash, restarting });
    if (restarting) { restartTimes.push(now); startEngine(true); }
  });
}

function call(method, params) {
  return new Promise((resolve, reject) => {
    if (!engine) return reject(new Error('The audio engine is not running'));
    const id = nextId++;
    pending.set(id, { resolve, reject });
    engine.stdin.write(JSON.stringify({ id, method, params: params || {} }) + '\n');
  });
}

const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
function readSettings() {
  try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch { return {}; }
}

// A small window that appears at once while the engine and the main window start up.
let splash = null;
function showSplash() {
  splash = new BrowserWindow({
    width: 480, height: 280, frame: false, resizable: false, movable: true, minimizable: false, maximizable: false,
    fullscreenable: false, skipTaskbar: true, show: false, backgroundColor: '#101216', title: 'Rigorous',
    icon: path.join(__dirname, 'icon.png'), webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  splash.once('ready-to-show', () => { if (splash) splash.show(); });
  splash.on('closed', () => { splash = null; });
  splash.loadFile(path.join(__dirname, 'splash.html'));
}
function splashText(t) {
  if (splash && !splash.isDestroyed()) splash.webContents.executeJavaScript('document.getElementById("st").textContent=' + JSON.stringify(t)).catch(() => {});
}
function closeSplash() { if (splash && !splash.isDestroyed()) splash.close(); }

function createWindow() {
  win = new BrowserWindow({
    show: false,
    width: 1480, height: 920, minWidth: 900, minHeight: 600,
    backgroundColor: themes.windowColour(readSettings()), title: 'Rigorous', autoHideMenuBar: true, icon: path.join(__dirname, 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  // The monitors and the Performance window are windows of their own (the page opens them with window.open), so they can be moved
  // anywhere, onto other monitors, outside the main window. Nothing else may open a window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url !== '' && url !== 'about:blank') return { action: 'deny' };
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        autoHideMenuBar: true, backgroundColor: themes.windowColour(readSettings()), icon: path.join(__dirname, 'icon.png'), minWidth: 300, minHeight: 180,
        webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
      },
    };
  });
  win.webContents.on('did-create-window', (child) => {
    // a remembered position may be on a monitor that is no longer there: bring such a window back onto a screen
    const b = child.getBounds();
    const seen = screen.getAllDisplays().some((d) => {
      const a = d.workArea;
      return Math.min(b.x + b.width, a.x + a.width) - Math.max(b.x, a.x) >= 120 && Math.min(b.y + b.height, a.y + a.height) - Math.max(b.y, a.y) >= 40;
    });
    if (!seen) child.center();
  });
  win.on('closed', () => { for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.destroy(); });
  if (process.platform === 'darwin') {
    // macOS needs a menu for Cmd+Q, Cmd+C and Cmd+V to work; the app draws its own menus inside the window.
    Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]));
  } else Menu.setApplicationMenu(null);
  // Anything that goes wrong in the window is written to engine.log so a blank window can be diagnosed.
  const note = (s) => { if (logStream) logStream.write('[window] ' + s + String.fromCharCode(10)); };
  win.webContents.on('did-fail-load', (e, code, desc, url) => note('did-fail-load ' + code + ' ' + desc + ' ' + url));
  win.webContents.on('render-process-gone', (e, d) => note('render-process-gone ' + d.reason + ' ' + d.exitCode));
  win.webContents.on('preload-error', (e, p, err) => note('preload-error ' + p + ' ' + err));
  win.webContents.on('console-message', (e, level, message, line, src) => { if (level >= 2) note('console ' + message + ' (' + src + ':' + line + ')'); });
  win.webContents.on('did-finish-load', () => note('loaded ' + win.webContents.getURL()));
  app.on('child-process-gone', (e, d) => note('child-process-gone ' + d.type + ' ' + d.reason));
  win.loadFile(uiIndex());
  // Show the main window once the engine has started and the page has loaded and has its theme on (or after 20 s regardless, so a stuck engine never hides it).
  const loaded = new Promise((r) => win.webContents.once('did-finish-load', r));
  let shown = false;
  const reveal = () => { if (shown || !win || win.isDestroyed()) return; shown = true; win.show(); win.focus(); closeSplash(); };
  ready.then(() => splashText('Loading the interface...'));
  Promise.all([ready, loaded, themed]).then(reveal);
  setTimeout(reveal, 20000);
  win.on('close', (e) => {
    if (forceQuit || !dirty) return;
    e.preventDefault();
    const r = dialog.showMessageBoxSync(win, { type: 'question', buttons: ['Save', 'Discard changes', 'Cancel'], defaultId: 0, cancelId: 2, message: 'Save changes to this project before closing?' });
    if (r === 0) win.webContents.send('menu', 'save-and-quit');
    else if (r === 1) { forceQuit = true; win.close(); }
  });
}

// A project file given to the app (double-clicked in the file manager, "Open with", or on the command line).
function projectArg(argv) {
  return argv.slice(1).find((a) => /\.(rigo|phproj)$/i.test(a) && fs.existsSync(a)) || null;
}
let initialFile = projectArg(process.argv);
function sendOpenFile(p) {
  if (win && !win.isDestroyed()) win.webContents.send('menu', 'open-file', p);
}

// Only one Rigorous at a time: opening another .rigo file hands it to the running window.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (e, argv) => {
    const p = projectArg(argv);
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
    if (p) sendOpenFile(p);
  });
}
// macOS delivers opened files as an event, possibly before the window exists
app.on('open-file', (e, p) => {
  e.preventDefault();
  if (win && !win.isDestroyed() && win.webContents.getURL()) sendOpenFile(p); else initialFile = p;
});

app.whenReady().then(() => {
  if (!app.hasSingleInstanceLock()) return;  // this one is about to quit: leave the running Rigorous's log alone
  showSplash();
  ipcMain.handle('app:initialFile', () => { const p = initialFile; initialFile = null; return p; });
  startEngine();
  ipcMain.handle('engine:ready', () => ready);
  ipcMain.handle('engine:call', (e, method, params) => call(method, params));
  ipcMain.handle('file:open', async () => {
    const r = await dialog.showOpenDialog(win, { filters: [{ name: 'Rigorous project', extensions: ['rigo'] }], properties: ['openFile'] });
    if (r.canceled || !r.filePaths[0]) return null;
    return { path: r.filePaths[0], text: fs.readFileSync(r.filePaths[0], 'utf8') };
  });
  ipcMain.handle('file:openPath', (e, p) => ({ path: p, text: fs.readFileSync(p, 'utf8') }));
  ipcMain.handle('file:save', async (e, p, text, saveAs) => {
    let target = p;
    if (!target || saveAs) {
      const r = await dialog.showSaveDialog(win, { defaultPath: p || 'untitled.rigo', filters: [{ name: 'Rigorous project', extensions: ['rigo'] }] });
      if (r.canceled || !r.filePath) return null;
      target = r.filePath;
    }
    fs.writeFileSync(target, text, 'utf8');
    return target;
  });
  ipcMain.handle('dialog:folder', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('settings:get', () => readSettings());
  ipcMain.handle('settings:set', (e, s) => { fs.writeFileSync(settingsFile(), JSON.stringify(s, null, 2)); return true; });
  const ownThemes = path.join(path.dirname(uiIndex()), 'themes');
  const themeHelp = () => fs.readFileSync(path.join(ownThemes, 'how-to-make-a-theme.txt'), 'utf8');
  ipcMain.handle('themes:list', () => themes.list(ownThemes, (id, why) => { if (logStream) logStream.write('[main] theme ' + id + ' left out: ' + why + '\n'); }));
  // The user's own themes. The page says which folder; only files in that one are served.
  let themeDir = '';
  ipcMain.handle('themes:custom', (e, dir, o) => { themeDir = dir || ''; return themes.custom(themeDir, { ...o, help: themeHelp() }); });
  // a theme's id: a built-in one's folder, or custom:<folder>
  ipcMain.handle('themes:copy', (e, id) => {
    const own = id.startsWith('custom:'), folder = id.slice(own ? 7 : 0);
    if (!themeDir || !folder || folder !== path.basename(folder) || folder.startsWith('.')) throw new Error('no such theme');
    return themes.copy(path.join(own ? themeDir : ownThemes, folder), themeDir);
  });
  ipcMain.handle('themes:help', () => themeHelp());
  protocol.handle('rigorous-theme', async (q) => {
    const f = q.method === 'GET' ? await themes.serve(themeDir, q.url) : null;
    if (!f) return new Response(null, { status: 404 });
    // (fonts are refused without Access-Control-Allow-Origin)
    return new Response(f.data, { headers: { 'Content-Type': f.type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Access-Control-Allow-Origin': '*' } });
  });
  ipcMain.handle('app:themed', () => themedResolve());
  // The user's plugin tags (see tagfile.js). A folder of '' means the default one.
  const where = () => ({ packaged: app.isPackaged, platform: process.platform, execPath: process.execPath, env: process.env, userData: app.getPath('userData') });
  ipcMain.handle('tags:load', (e, o) => tagfile.load(where(), o));
  ipcMain.handle('tags:inspect', (e, folder) => tagfile.inspect(where(), folder));
  ipcMain.handle('tags:save', (e, dir, stamp, text) => tagfile.save(dir, stamp, text));
  // {file, text}, or null if the user chose nothing
  const pickText = async (name, extensions) => {
    const r = await dialog.showOpenDialog(win, { filters: [{ name, extensions }, { name: 'All files', extensions: ['*'] }], properties: ['openFile'] });
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
  };
  ipcMain.handle('tags:pick', async () => {
    const file = await pickText('Plugin tags', ['json']);
    return file && { file, text: await fs.promises.readFile(file, 'utf8') };
  });
  ipcMain.handle('tags:reaper', () => tagfile.findReaper({ platform: process.platform, env: process.env, home: os.homedir() }));
  ipcMain.handle('tags:pickReaper', async () => {
    const file = await pickText('REAPER categories (reaper-fxtags.ini)', ['ini']);
    return file && tagfile.readReaper(file);
  });
  ipcMain.handle('tags:export', async (e, text) => {
    const r = await dialog.showSaveDialog(win, { defaultPath: 'plugin-tags-copy.json', filters: [{ name: 'Plugin tags', extensions: ['json'] }] });
    if (r.canceled || !r.filePath) return null;
    await fs.promises.writeFile(r.filePath, text, 'utf8');
    return r.filePath;
  });
  ipcMain.handle('app:setTitle', (e, t) => { if (win) win.setTitle(t); });
  ipcMain.handle('app:setDirty', (e, d) => { dirty = !!d; });
  ipcMain.handle('app:quit', () => { forceQuit = true; app.quit(); });
  ipcMain.handle('app:version', () => app.getVersion());
  // CPU (percent of one core) and memory of Rigorous's own Electron processes, for the Performance window
  ipcMain.handle('app:metrics', () => app.getAppMetrics().map((m) => ({
    pid: m.pid, type: m.type, name: m.name || '', cpu: m.cpu.percentCPUUsage, ram: (m.memory.workingSetSize || 0) * 1024,
  })));
  // A copy of the open project, kept up to date by the page, so a crash can be recovered from (see "crash recovery" in UI/app.js).
  ipcMain.handle('recovery:write', (e, text) => { try { fs.writeFileSync(recoveryFile(), text); return true; } catch { return false; } });
  ipcMain.handle('recovery:read', () => { try { return fs.readFileSync(recoveryFile(), 'utf8'); } catch { return null; } });
  ipcMain.handle('recovery:clear', () => { try { fs.rmSync(recoveryFile(), { force: true }); } catch { /* ignore */ } return true; });
  ipcMain.handle('app:logPath', () => path.join(app.getPath('userData'), 'engine.log'));
  // The engine log for the Help > View engine log window: its path and (the end of) its text. A very long log is cut at the start.
  ipcMain.handle('app:readLog', () => {
    const file = path.join(app.getPath('userData'), 'engine.log');
    const max = 1024 * 1024;
    try {
      const buf = fs.readFileSync(file);
      const cut = buf.length > max;
      return { path: file, text: buf.subarray(cut ? buf.length - max : 0).toString('utf8'), truncated: cut };
    } catch (e) { return { path: file, text: '', truncated: false, error: e.message }; }
  });
  ipcMain.handle('app:showLog', () => {
    const file = path.join(app.getPath('userData'), 'engine.log');
    if (fs.existsSync(file)) shell.showItemInFolder(file); else shell.openPath(app.getPath('userData'));
    return true;
  });
  // Only the project's own web pages can be opened from the page (Help menu), never an address the page supplies.
  const EXTERNAL = { docs: 'https://yorkshiretwist.github.io/Rigorous/', repo: 'https://github.com/yorkshiretwist/Rigorous' };
  ipcMain.handle('app:openExternal', (e, which) => { if (EXTERNAL[which]) { shell.openExternal(EXTERNAL[which]); return true; } return false; });
  createWindow();
});

app.on('window-all-closed', () => {
  quitting = true;
  if (engine) { try { engine.stdin.end(); } catch (e) { /* ignore */ } setTimeout(() => { if (engine) engine.kill(); }, 800); }
  app.quit();
});
app.on('before-quit', () => { quitting = true; try { fs.rmSync(recoveryFile(), { force: true }); } catch { /* ignore */ } if (engine) { try { engine.kill(); } catch (e) { /* ignore */ } } });
