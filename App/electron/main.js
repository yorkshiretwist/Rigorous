// Electron main process: starts the audio engine, bridges it to the renderer, and owns files, settings and the window.
const { app, BrowserWindow, ipcMain, dialog, Menu } = require('electron');

// AppImages run from a temporary mount, so Chromium's setuid sandbox helper cannot be used there; on Linux the
// window only ever shows this app's own local files.
if (process.platform === 'linux') {
  app.commandLine.appendSwitch('no-sandbox');
  // Some systems have an unusable /dev/shm (wrong permissions, or hidden from the app), which stops Chromium drawing at all.
  // This makes it use the temp folder for shared memory instead.
  app.commandLine.appendSwitch('disable-dev-shm-usage');
  // The UI is flat 2D drawing, so GPU compositing buys nothing, and on several Linux setups (virtual machines, some Wayland
  // and NVIDIA drivers) it leaves the window completely black. Set RIGOROUS_GPU=1 to turn it back on.
  if (!process.env.RIGOROUS_GPU) app.disableHardwareAcceleration();
}
const path = require('node:path');
const fs = require('node:fs');
const readline = require('node:readline');
const { spawn } = require('node:child_process');

let win = null;
let engine = null;
let nextId = 1;
const pending = new Map();
let readyResolve;
const ready = new Promise((r) => { readyResolve = r; });
let dirty = false;
let forceQuit = false;
let logStream = null;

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

function startEngine() {
  const exe = enginePath();
  logStream = fs.createWriteStream(path.join(app.getPath('userData'), 'engine.log'), { flags: 'w' });
  if (!fs.existsSync(exe)) {
    dialog.showErrorBox('Rigorous', 'The audio engine was not found:\n' + exe);
    return;
  }
  engine = spawn(exe, [], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  engine.stderr.on('data', (d) => logStream.write(d));
  readline.createInterface({ input: engine.stdout }).on('line', (line) => {
    let m;
    try { m = JSON.parse(line); } catch { return; }
    if (m.event) {
      if (m.event === 'ready') readyResolve(m.params);
      if (win && !win.isDestroyed()) win.webContents.send('engine:event', m.event, m.params);
      return;
    }
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    if (m.error) p.reject(new Error(m.error)); else p.resolve(m.result);
  });
  engine.on('exit', (code) => {
    logStream.write('\n[main] engine exited with code ' + code + '\n');
    for (const p of pending.values()) p.reject(new Error('The audio engine stopped'));
    pending.clear();
    engine = null;
    if (win && !win.isDestroyed()) win.webContents.send('engine:event', 'engine.exit', { code });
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

function createWindow() {
  win = new BrowserWindow({
    width: 1480, height: 920, minWidth: 900, minHeight: 600,
    backgroundColor: '#101216', title: 'Rigorous', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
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
  win.on('close', (e) => {
    if (forceQuit || !dirty) return;
    e.preventDefault();
    const r = dialog.showMessageBoxSync(win, { type: 'question', buttons: ['Save', 'Discard changes', 'Cancel'], defaultId: 0, cancelId: 2, message: 'Save changes to this project before closing?' });
    if (r === 0) win.webContents.send('menu', 'save-and-quit');
    else if (r === 1) { forceQuit = true; win.close(); }
  });
}

app.whenReady().then(() => {
  startEngine();
  ipcMain.handle('engine:ready', () => ready);
  ipcMain.handle('engine:call', (e, method, params) => call(method, params));
  ipcMain.handle('file:open', async () => {
    const r = await dialog.showOpenDialog(win, { filters: [{ name: 'Rigorous project', extensions: ['rigorous', 'phproj'] }], properties: ['openFile'] });
    if (r.canceled || !r.filePaths[0]) return null;
    return { path: r.filePaths[0], text: fs.readFileSync(r.filePaths[0], 'utf8') };
  });
  ipcMain.handle('file:openPath', (e, p) => ({ path: p, text: fs.readFileSync(p, 'utf8') }));
  ipcMain.handle('file:save', async (e, p, text, saveAs) => {
    let target = p;
    if (!target || saveAs) {
      const r = await dialog.showSaveDialog(win, { defaultPath: p || 'untitled.rigorous', filters: [{ name: 'Rigorous project', extensions: ['rigorous'] }] });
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
  ipcMain.handle('app:setTitle', (e, t) => { if (win) win.setTitle(t); });
  ipcMain.handle('app:setDirty', (e, d) => { dirty = !!d; });
  ipcMain.handle('app:quit', () => { forceQuit = true; app.quit(); });
  ipcMain.handle('app:version', () => app.getVersion());
  ipcMain.handle('app:logPath', () => path.join(app.getPath('userData'), 'engine.log'));
  createWindow();
});

app.on('window-all-closed', () => {
  if (engine) { try { engine.stdin.end(); } catch (e) { /* ignore */ } setTimeout(() => { if (engine) engine.kill(); }, 800); }
  app.quit();
});
app.on('before-quit', () => { if (engine) { try { engine.kill(); } catch (e) { /* ignore */ } } });
