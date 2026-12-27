// Tarkov Buddi App desktop app: main process.
// Serves the board from app://board/, gives it read-only access to the game's
// Logs and Screenshots folders, and owns the window (normal or floating map),
// the global hotkey, notifications, the tray icon and auto-updates.
const { app, BrowserWindow, protocol, net, ipcMain, globalShortcut, Notification, Tray, Menu, nativeImage, shell, screen } = require('electron');
// The stash helper's text reader (Tesseract) runs in its own threads: a failure there (say, a dropped connection)
// is logged, not shown as a crash box. Every other error still shows as before.
process.on('uncaughtException', (e) => {
  const t = String((e && (e.stack || e.message)) || e);
  if (/tesseract|traineddata|tessdata/i.test(t)) { console.error('text reader:', t); return; }
  try { require('electron').dialog.showErrorBox('A JavaScript error occurred in the main process', t); } catch { console.error(t); }
});
const path = require('path');
const fs = require('fs');
const os = require('os');
const { pathToFileURL } = require('url');
const { execFile } = require('child_process');
const stash = require('./stash');

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);

// The app was called Tarkov Squad Board before: keep using that settings folder so nothing (sign-in, settings, caches) is lost.
app.setPath('userData', path.join(app.getPath('appData'), 'Tarkov Squad Board'));
if (!app.requestSingleInstanceLock()) app.quit();

const RENDERER = path.join(__dirname, 'renderer');
const CFG_FILE = () => path.join(app.getPath('userData'), 'window.json');
let cfg = { overlay: false, bounds: {}, autoStart: false, openWithGame: true };
let win = null, tray = null, icon = null, hotkey = '', quitting = false;

function loadCfg() { try { cfg = { ...cfg, ...JSON.parse(fs.readFileSync(CFG_FILE(), 'utf8')) }; } catch { /* first run */ } }
function saveCfg() { try { fs.writeFileSync(CFG_FILE(), JSON.stringify(cfg)); } catch { /* not fatal */ } }
const mode = () => (cfg.overlay ? 'overlay' : 'normal');

function rememberBounds() { if (win && !win.isDestroyed() && !win.isMinimized() && !win.isFullScreen()) { cfg.bounds[mode()] = win.getBounds(); saveCfg(); } }

// ---------- start with Windows, and open when the game starts ----------
const startHidden = process.argv.includes('--tray');
function applyLoginItem() {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  try { app.setLoginItemSettings({ openAtLogin: !!cfg.autoStart, args: ['--tray'] }); } catch { /* not fatal */ }
}
let gameUp = null, gameTimer = null;
function checkGame() {
  if (process.platform !== 'win32') return;
  execFile('tasklist', ['/FI', 'IMAGENAME eq EscapeFromTarkov.exe', '/FO', 'CSV', '/NH'], { timeout: 8000, windowsHide: true }, (err, out) => {
    if (err) return;
    const up = /EscapeFromTarkov\.exe/i.test(String(out));
    const was = gameUp; gameUp = up;
    // only on the change from not running to running (and on start-up in the tray, if it's already running)
    if (up && was !== true && (was === false || startHidden) && cfg.openWithGame && win && !win.isDestroyed()) {
      if (cfg.overlay) { win.showInactive(); win.setAlwaysOnTop(true, 'screen-saver'); } else { if (win.isMinimized()) win.restore(); win.show(); }
      win.webContents.send('game:state', { up: true });
    } else if (!up && was === true && win && !win.isDestroyed()) win.webContents.send('game:state', { up: false });
  });
}
function watchGame() { clearInterval(gameTimer); clearTimeout(gameTimer); gameTimer = null; if (process.platform === 'win32' && (cfg.openWithGame || cfg.autoStart)) { checkGame(); gameTimer = setTimeout(function again() { checkGame(); gameTimer = setTimeout(again, gameUp ? 30000 : 8000); }, 8000); } }
/* In raid the app stays out of the game's way: its processes drop to below-normal priority (Windows gives the game
   the CPU first) and the stash readers shrink to one. Out of raid everything goes back to normal. */
let inRaid = null; // unknown until the board has read the logs
function setRaid(on) {
  on = !!on; if (on === inRaid) return; inRaid = on;
  const os = require('os'), pr = on ? os.constants.priority.PRIORITY_BELOW_NORMAL : os.constants.priority.PRIORITY_NORMAL;
  for (const m of app.getAppMetrics()) { try { os.setPriority(m.pid, pr); } catch { /* not allowed */ } }
  try { stash.setLowUse(on); } catch { /* not set up */ }
}
ipcMain.handle('app:raid', (_e, on) => { setRaid(on); return true; });
ipcMain.handle('startup:get', () => ({ autoStart: !!cfg.autoStart, openWithGame: !!cfg.openWithGame, packaged: app.isPackaged, gameUp: !!gameUp }));
ipcMain.handle('startup:set', (_e, o) => {
  if (o && typeof o.autoStart === 'boolean') cfg.autoStart = o.autoStart;
  if (o && typeof o.openWithGame === 'boolean') cfg.openWithGame = o.openWithGame;
  saveCfg(); applyLoginItem(); watchGame();
  return { autoStart: cfg.autoStart, openWithGame: cfg.openWithGame };
});

function createWindow() {
  const ov = !!cfg.overlay;
  const b = cfg.bounds[mode()] || {};
  const w = new BrowserWindow({
    width: b.width || (ov ? 560 : 1280), height: b.height || (ov ? 620 : 860),
    ...(b.x != null ? { x: b.x, y: b.y } : {}),
    minWidth: ov ? 300 : 640, minHeight: ov ? 240 : 480,
    show: !startHidden, frame: !ov, alwaysOnTop: ov, skipTaskbar: false, fullscreen: !ov, // the full board opens borderless full screen
    backgroundColor: '#16181a', title: 'Tarkov Buddi App', autoHideMenuBar: true,
    ...(icon ? { icon } : {}),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  if (ov) w.setAlwaysOnTop(true, 'screen-saver');
  // F11 toggles full screen (Esc stays free for the board's own cancel)
  w.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown' || cfg.overlay) return;
    if (input.key === 'F11') { w.setFullScreen(!w.isFullScreen()); e.preventDefault(); }
  });
  w.setMenuBarVisibility(false);
  w.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  w.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://board/')) { e.preventDefault(); if (/^https:\/\//i.test(url)) shell.openExternal(url); } });
  w.on('close', (e) => {
    if (w === win && !w.isFullScreen()) rememberBounds();
    // started with Windows: closing the window keeps the app in the tray, watching for the game
    if (w === win && !quitting && cfg.autoStart) { e.preventDefault(); w.hide(); }
  });
  w.on('closed', () => { if (w === win) { win = null; if (!quitting) app.quit(); } });
  w.loadURL('app://board/index.html');
  return w;
}

// Swap between the normal window and the frameless always-on-top map.
function setOverlay(on) {
  on = !!on;
  if (on === !!cfg.overlay && win) return false;
  rememberBounds();
  cfg.overlay = on; saveCfg();
  const old = win;
  win = createWindow();
  if (old && !old.isDestroyed()) { old.removeAllListeners('closed'); old.destroy(); }
  return true;
}

function toggleShown() {
  if (!win) return;
  if (win.isVisible() && !win.isMinimized()) win.hide();
  else if (cfg.overlay) { win.showInactive(); win.setAlwaysOnTop(true, 'screen-saver'); } // keep the game focused
  else { win.show(); win.focus(); }
}

function buildTray() {
  if (!icon) return;
  const img = icon.resize({ width: 16, height: 16 });
  if (!tray) { tray = new Tray(img); tray.setToolTip('Tarkov Buddi App'); tray.on('click', () => { if (win) { win.show(); win.focus(); } }); }
  else tray.setImage(img);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Show board', click: () => { if (win) { win.show(); win.focus(); } } },
    { label: cfg.overlay ? 'Full window' : 'Float the map over the game', click: () => setOverlay(!cfg.overlay) },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit(); } },
  ]));
}

// ---------- read-only file access for the game's folders ----------
const expand = (p) => {
  p = String(p || '');
  if (p.startsWith('~/') || p === '~') p = path.join(os.homedir(), p.slice(2));
  else if (!path.isAbsolute(p)) p = path.join(os.homedir(), p);
  return path.normalize(p);
};
const MAX_READ = 40 * 1024 * 1024;
// Where Tarkov's Screenshots folders are: Windows' own Documents folder (it follows OneDrive and moved folders),
// every OneDrive folder's Documents, then a short search of your home folder. Only folder names and dates are read.
ipcMain.handle('shots:find', async () => {
  const home = os.homedir(), seen = new Map(), add = async (dir, how) => {
    const p = path.join(dir, 'Escape from Tarkov', 'Screenshots'), k = p.toLowerCase(); if (seen.has(k)) return;
    try { const st = await fs.promises.stat(p); if (!st.isDirectory()) return; } catch { return; }
    let n = 0, newest = 0;
    try { for (const d of await fs.promises.readdir(p, { withFileTypes: true })) { if (!d.isFile() || !/\.(png|jpe?g|bmp)$/i.test(d.name)) continue; n++; if (n <= 4000) { try { const t = (await fs.promises.stat(path.join(p, d.name))).mtimeMs; if (t > newest) newest = t; } catch { /* gone */ } } } } catch { /* unreadable */ }
    seen.set(k, { path: p.replace(/\\/g, '/'), how, n, newest });
  };
  try { await add(app.getPath('documents'), 'Your Documents folder'); } catch { /* no Documents */ }
  await add(path.join(home, 'Documents'), 'Documents');
  try { for (const d of await fs.promises.readdir(home, { withFileTypes: true })) if (d.isDirectory() && /^onedrive/i.test(d.name)) { for (const sub of ['Documents', 'Dokumente', 'Documentos', 'Documenti', 'Mes documents']) await add(path.join(home, d.name, sub), d.name + ' Documents'); } } catch { /* no home */ }
  // a short search of the home folder (3 levels), for Documents folders moved somewhere else
  const skip = /^(appdata|\.|node_modules|application data|local settings|music|videos|pictures|downloads|saved games|3d objects|contacts|favorites|links|searches)$/i;
  const walk = async (dir, depth) => {
    if (depth > 3 || seen.size >= 6) return; let list; try { list = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const d of list) { if (!d.isDirectory() || skip.test(d.name)) continue; const p = path.join(dir, d.name);
      if (d.name.toLowerCase() === 'escape from tarkov') await add(dir, 'Found in ' + path.relative(home, dir).replace(/\\/g, '/'));
      else await walk(p, depth + 1); }
  };
  await walk(home, 0);
  return [...seen.values()].sort((a, b) => b.newest - a.newest || b.n - a.n);
});
ipcMain.handle('fs:readdir', async (_e, p) => (await fs.promises.readdir(expand(p), { withFileTypes: true }))
  .map((d) => ({ name: d.name, isFile: d.isFile(), isDirectory: d.isDirectory(), isSymbolicLink: d.isSymbolicLink() })));
ipcMain.handle('fs:stat', async (_e, p) => { const s = await fs.promises.stat(expand(p)); return { size: s.size, mtimeMs: s.mtimeMs, ctimeMs: s.ctimeMs, birthtimeMs: s.birthtimeMs, isFile: s.isFile(), isDirectory: s.isDirectory(), isSymbolicLink: false }; });
ipcMain.handle('fs:exists', async (_e, p) => { try { await fs.promises.access(expand(p)); return true; } catch { return false; } });
ipcMain.handle('fs:readText', async (_e, p) => {
  const f = expand(p); const s = await fs.promises.stat(f);
  if (s.size > MAX_READ) throw new Error('EFBIG: file too large');
  return fs.promises.readFile(f, 'utf8');
});
// the part of a growing log added since `from` (bytes), so the board doesn't re-read whole logs every few seconds
ipcMain.handle('fs:readFrom', async (_e, p, from) => {
  const f = expand(p), s = await fs.promises.stat(f); let at = Math.max(0, Math.floor(+from || 0));
  if (at > s.size) at = 0; // the file was replaced: start again
  if (s.size - at > MAX_READ) throw new Error('EFBIG: file too large');
  const fh = await fs.promises.open(f, 'r');
  try { const buf = Buffer.alloc(s.size - at); const { bytesRead } = await fh.read(buf, 0, buf.length, at); return { from: at, size: at + bytesRead, text: buf.subarray(0, bytesRead).toString('utf8') }; }
  finally { await fh.close(); }
});
ipcMain.handle('eft:installReg', () => new Promise((resolve) => {
  if (process.platform !== 'win32') return resolve('');
  execFile('reg', ['query', 'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\EscapeFromTarkov', '/v', 'InstallLocation'], { timeout: 6000, windowsHide: true },
    (err, stdout) => resolve(err ? '' : String(stdout || '')));
}));

// ---------- screenshot clean-up (the person turns it on; only Tarkov's Screenshots folder, only pictures) ----------
const shotDirOk = (d) => /escape from tarkov[\\/]+screenshots[\\/]*$/i.test(expand(d));
async function shotFiles(d) {
  const dir = expand(d), out = [];
  for (const e of await fs.promises.readdir(dir, { withFileTypes: true })) {
    if (!e.isFile() || !/\.(png|jpe?g|bmp)$/i.test(e.name)) continue;
    try { const st = await fs.promises.stat(path.join(dir, e.name)); out.push({ f: path.join(dir, e.name), size: st.size, t: st.mtimeMs }); } catch { /* gone */ }
  }
  return out;
}
ipcMain.handle('shots:info', async (_e, d) => { if (!shotDirOk(d)) throw new Error('not the Tarkov Screenshots folder'); const fl = await shotFiles(d); return { n: fl.length, bytes: fl.reduce((a, x) => a + x.size, 0) }; });
ipcMain.handle('shots:clean', async (_e, d, olderMs) => {
  if (!shotDirOk(d)) throw new Error('not the Tarkov Screenshots folder');
  const age = Math.max(60 * 60 * 1000, +olderMs || 0), cut = Date.now() - age; let n = 0, bytes = 0;
  for (const x of await shotFiles(d)) if (x.t < cut) { try { await fs.promises.unlink(x.f); n++; bytes += x.size; } catch { /* in use */ } }
  return { n, bytes };
});

// ---------- TarkovTracker: called from here so the token never leaves this computer ----------
ipcMain.handle('tt:fetch', async (_e, url, token) => {
  url = String(url || '');
  if (!/^https:\/\/[\w.-]+(\/[\w./-]*)?$/.test(url)) throw new Error('bad TarkovTracker address');
  if (!/^[\w.-]{8,200}$/.test(String(token || ''))) throw new Error('bad token');
  const r = await net.fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
  return r.text();
});

// ---------- extract positions from Tarkov.dev (for lining up maps), cached for a week ----------
const prettyExtract = (n) => String(n || '').replace(/^ex_[a-z]+_/i, '').replace(/^(pmc|scav|shared|coop)_/i, '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
// Tarkov.dev map data: extracts (for lining up maps) plus the extra layers the map can show
// (transits, power switches, locked doors and their keys, boss spawns, hazards). Cached for 7 days.
let mapDataP = null;
function tarkovMaps() {
  if (mapDataP) return mapDataP;
  mapDataP = (async () => {
    const file = path.join(app.getPath('userData'), 'mapdata.json');
    try { const c = JSON.parse(await fs.promises.readFile(file, 'utf8')); if (c.v === 6 && Date.now() - c.at < 7 * 864e5 && c.ext) return c; } catch { /* none cached */ }
    const get = async (u) => { const r = await net.fetch(u); if (!r.ok) throw new Error('Tarkov.dev answered ' + r.status); return r.json(); };
    const [mj, lj] = await Promise.all([get('https://json.tarkov.dev/regular/maps'), get('https://json.tarkov.dev/regular/maps_en').catch(() => ({}))]);
    const L = (lj && (lj.data || lj)) || {};
    const T = (k, fb) => String((k != null && (L[k] || L[k + ' Name'] || L[k + ' Description'])) || fb || '').slice(0, 80);
    const raw = (mj && mj.data && mj.data.maps) || {};
    const pos = (o) => { const p = o && o.position; return p && isFinite(p.x) && isFinite(p.z) ? { x: +p.x, y: +p.y || 0, z: +p.z } : null; };
    const idOf = (x) => (x && typeof x === 'object' ? x.id || x.name || '' : x || '');
    const ext = {}, layers = {};
    for (const m of Object.values(raw)) {
      let slug = String(m.normalizedName || '');
      if (slug === 'ground-zero-21' || slug === 'ground-zero-tutorial') slug = 'ground-zero';
      if (slug === 'night-factory') slug = 'factory';
      if (!slug || (ext[slug] && ext[slug].length)) continue;
      const seen = new Set(), list = [];
      for (const e of Array.isArray(m.extracts) ? m.extracts : []) {
        const p = pos(e); if (!p) continue;
        const label = T(e.name, prettyExtract(e.name)).slice(0, 60);
        const key = label.toLowerCase(); if (seen.has(key)) continue; seen.add(key);
        list.push({ id: String(e.id || e.name).replace(/[^\w-]/g, '').slice(0, 48), label, x: p.x, y: p.y, z: p.z, faction: String(e.faction || '') });
      }
      ext[slug] = list;
      const ly = { transits: [], switches: [], locks: [], bosses: [], hazards: [], stashes: [], loot: [], loose: [] };
      // buried stashes (buried barrel caches) and hidden stashes (ground caches)
      const lc0 = (mj && mj.data && mj.data.lootContainers) || {}, lc = Array.isArray(lc0) ? Object.fromEntries(lc0.map((c) => [c && c.id, c])) : lc0, kind = (id) => { const c = lc[id] || {}, n = String(c.normalizedName || T(c.name, '') || '').toLowerCase(); return /buried/.test(n) ? 'buried' : /ground-?\s*cache/.test(n) ? 'hidden' : ''; };
      for (const c of Array.isArray(m.lootContainers) ? m.lootContainers : []) { const k = kind(idOf(c.lootContainer)), p = k && pos(c); if (p) ly.stashes.push({ ...p, kind: k }); }
      // every lootable container (by its in-game name) and every loose-loot spot with the items that can spawn there
      const r1 = (v) => Math.round(v * 10) / 10;
      for (const c of Array.isArray(m.lootContainers) ? m.lootContainers : []) { const id = idOf(c.lootContainer), p = pos(c); if (!p || kind(id)) continue; const n = T((lc[id] || {}).name || id + ' Name', '') || String((lc[id] || {}).normalizedName || ''); if (n) ly.loot.push({ x: r1(p.x), y: r1(p.y), z: r1(p.z), c: n.slice(0, 40) }); }
      for (const l of Array.isArray(m.lootLoose) ? m.lootLoose : []) { const p = pos(l); if (p) ly.loose.push({ x: r1(p.x), y: r1(p.y), z: r1(p.z), it: (Array.isArray(l.items) ? l.items : []).map((x) => String(idOf(x))).filter(Boolean) }); }
      for (const t of Array.isArray(m.transits) ? m.transits : []) { const p = pos(t); if (p) ly.transits.push({ ...p, label: T(t.description, 'Transit'), cond: T(t.conditions, '') }); }
      for (const w of Array.isArray(m.switches) ? m.switches : []) {
        const p = pos(w); if (!p) continue;
        const acts = (Array.isArray(w.activates) ? w.activates : []).map((a) => String(idOf(a && (a.target || a))).replace(/[^\w-]/g, '').slice(0, 48)).filter(Boolean);
        ly.switches.push({ ...p, label: T(w.name, '') || T('switch_' + w.id, '') || 'Switch', type: String(w.switchType || ''), acts });
      }
      for (const k of Array.isArray(m.locks) ? m.locks : []) { const p = pos(k); if (p) ly.locks.push({ ...p, key: String(idOf(k.key)).slice(0, 40), type: String(k.lockType || ''), power: !!k.needsPower }); }
      const spawnAt = {};
      for (const sp of Array.isArray(m.spawns) ? m.spawns : []) { const p = pos(sp); if (p && sp.zoneName) (spawnAt[sp.zoneName] = spawnAt[sp.zoneName] || []).push({ p, boss: (sp.categories || []).includes('boss') }); }
      for (const bo of Array.isArray(m.bosses) ? m.bosses : []) {
        const mob = String(idOf(bo.mob || bo.boss) || bo.name || ''), name = T(mob, mob.replace(/^boss/, '') || 'Boss'), chance = +bo.spawnChance || 0;
        for (const loc of Array.isArray(bo.spawnLocations) ? bo.spawnLocations : []) {
          const own = (Array.isArray(loc.positions) ? loc.positions : []).map((q) => pos({ position: q })).filter(Boolean).map((p) => ({ p }));
          const spots = (own.length ? own : (spawnAt[loc.spawnKey] || spawnAt[loc.name] || []).filter((x) => x.boss)).slice(0, 3);
          for (const sp of spots) ly.bosses.push({ ...sp.p, label: name, chance: Math.round(chance * 100), where: T(loc.name, loc.name || '') });
        }
      }
      for (const hz of Array.isArray(m.hazards) ? m.hazards : []) { const p = pos(hz); if (p) ly.hazards.push({ ...p, label: T(hz.name, hz.hazardType || 'Hazard'), type: String(hz.hazardType || '') }); }
      layers[slug] = ly;
    }
    const out = { v: 6, at: Date.now(), ext, layers };
    try { await fs.promises.writeFile(file, JSON.stringify(out)); } catch { /* not fatal */ }
    return out;
  })().catch((e) => { mapDataP = null; throw e; });
  return mapDataP;
}
// Bosses tab: PvP and PvE spawn data from Tarkov.dev, kept for an hour (the last good copy is used if it can't be reached)
let bossMem = null, bossP = null;
ipcMain.handle('bosses:data', (_e, fresh) => {
  if (bossMem && !fresh && Date.now() - bossMem.at < 3600e3) return bossMem;
  if (bossMem && Date.now() - bossMem.at < 120e3) return bossMem;
  if (bossP) return bossP;
  return (bossP = (async () => {
    const file = path.join(app.getPath('userData'), 'bosses.json'); let old = null;
    try { old = JSON.parse(await fs.promises.readFile(file, 'utf8')); if (old.v !== 1) old = null; } catch { /* none cached */ }
    if (old && !fresh && Date.now() - old.at < 3600e3) return (bossMem = old);
    const get = async (f) => { const r = await net.fetch('https://json.tarkov.dev/' + f); if (!r.ok) throw new Error('Tarkov.dev answered ' + r.status); return r.json(); };
    try {
      const [pvp, pve, en] = await Promise.all([get('regular/maps'), get('pve/maps').catch(() => null), get('regular/maps_en').catch(() => ({}))]);
      const out = { v: 1, at: Date.now(), ...require('./bosses').build(pvp, pve, en) };
      if (!out.bosses.length) throw new Error('Tarkov.dev sent no bosses');
      try { await fs.promises.writeFile(file, JSON.stringify(out)); } catch { /* not fatal */ }
      return (bossMem = out);
    } catch (e) { if (old) return { ...old, stale: true }; throw e; }
  })().finally(() => { bossP = null; }));
});
// A map saved from a web page (.html): its map tiles are image files in the page's own folder ("<name>_files").
// Reads only image files inside the folder the page was saved in.
// Admin: one floor's map tiles from Tarkov.dev's image server (only its maps folder), a few at a time;
// tiles that don't exist come back empty
// the full-screen map uses window full screen (like F11): Electron drops the page's own full-screen mode on any Esc,
// which would leave the map on a tap. Whatever the window was before is put back when the map leaves full screen.
const fsBefore = new WeakMap();
ipcMain.handle('win:fs', (e, on) => {
  const w = BrowserWindow.fromWebContents(e.sender); if (!w) return false;
  if (on) { if (!fsBefore.has(w)) fsBefore.set(w, w.isFullScreen()); w.setFullScreen(true); }
  else { const was = fsBefore.has(w) ? fsBefore.get(w) : false; fsBefore.delete(w); w.setFullScreen(!!was); }
  return true;
});
// a quest's page on the Escape from Tarkov wiki (Fandom), as the article's HTML from the wiki's own API: only that wiki
const wikiCache = new Map();
ipcMain.handle('wiki:page', async (_e, url) => {
  url = String(url || '');
  const m = /^https:\/\/escapefromtarkov\.fandom\.com\/wiki\/([^?#]+)$/.exec(url); if (!m) return null;
  if (wikiCache.has(url)) return wikiCache.get(url);
  const title = decodeURIComponent(m[1]);
  try {
    const r = await net.fetch('https://escapefromtarkov.fandom.com/api.php?action=parse&format=json&formatversion=2&redirects=1&prop=text&disableeditsection=1&page=' + encodeURIComponent(title), { headers: { 'User-Agent': 'TarkovBuddi/' + app.getVersion() + ' (desktop app; quest pictures)' } });
    if (!r.ok) return null;
    const j = await r.json(), html = j && j.parse && j.parse.text;
    if (typeof html !== 'string' || html.length > 8e6) return null;
    if (wikiCache.size > 60) wikiCache.clear(); wikiCache.set(url, html); return html;
  } catch { return null; }
});
// Tarkov.dev's abstract (SVG) map for a map: only its own map files, as text
ipcMain.handle('tdsvg:get', async (_e, url) => {
  url = String(url || '');
  if (!/^https:\/\/assets\.tarkov\.dev\/maps\/svg\/[\w.-]+\.svg$/.test(url)) return null;
  try { const r = await net.fetch(url); if (!r.ok) return null; const t = await r.text(); return t.length < 40e6 ? t : null; } catch { return null; }
});
ipcMain.handle('tiles:get', async (_e, tpl, z, cells) => {
  tpl = String(tpl || '');
  if (!/^https:\/\/assets\.tarkov\.dev\/maps\/[\w./-]+\{z\}\/\{x\}\/\{y\}\.(png|jpg|webp)$/.test(tpl) || !Array.isArray(cells)) return [];
  z = Math.max(0, Math.min(7, Math.round(+z || 0)));
  const list = cells.slice(0, 1200).map((c) => [Math.round(+c[0]), Math.round(+c[1])]), out = new Array(list.length).fill(null);
  let next = 0;
  const worker = async () => {
    while (next < list.length) {
      const i = next++, [x, y] = list[i];
      try {
        const r = await net.fetch(tpl.replace('{z}', z).replace('{x}', x).replace('{y}', y));
        if (!r.ok) continue;
        const b = Buffer.from(await r.arrayBuffer()); if (b.length > 4e6) continue;
        out[i] = `data:${r.headers.get('content-type') || 'image/png'};base64,` + b.toString('base64');
      } catch { /* missing tile: left empty */ }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return out;
});
ipcMain.handle('map:pageFiles', async (_e, htmlPath, srcs) => {
  htmlPath = String(htmlPath || '');
  if (!/\.html?$/i.test(htmlPath) || !Array.isArray(srcs)) return [];
  const base = path.dirname(path.resolve(htmlPath)), out = [];
  for (const src of srcs.slice(0, 4000)) {
    try {
      let rel = String(src || ''); if (/^[a-z]+:/i.test(rel)) continue; // only files saved next to the page
      rel = decodeURIComponent(rel.split(/[?#]/)[0]).replace(/^\.\//, '');
      const p = path.resolve(base, rel);
      if (!p.startsWith(base + path.sep) || !/\.(png|jpe?g|webp)$/i.test(p)) continue;
      const st = await fs.promises.stat(p); if (!st.isFile() || st.size > 8e6) continue;
      const ext = path.extname(p).slice(1).toLowerCase().replace('jpg', 'jpeg');
      out.push({ src, data: `data:image/${ext};base64,` + (await fs.promises.readFile(p)).toString('base64') });
    } catch { /* missing tile: left blank */ }
  }
  return out;
});
ipcMain.handle('tarkovdev:extracts', async () => (await tarkovMaps()).ext);
// Admin: forget the saved copy and download Tarkov.dev's map data again
ipcMain.handle('tarkovdev:refresh', async () => {
  mapDataP = null;
  try { await fs.promises.unlink(path.join(app.getPath('userData'), 'mapdata.json')); } catch { /* none saved */ }
  const d = await tarkovMaps();
  return { ext: d.ext, layers: d.layers, at: d.at };
});
ipcMain.handle('tarkovdev:mapdata', async () => (await tarkovMaps()).layers);

// ---------- window, hotkey, notifications, icon ----------
let updReady = null;
ipcMain.handle('app:version', () => app.getVersion());
ipcMain.handle('app:quit', () => { quitting = true; app.quit(); });
ipcMain.handle('win:isOverlay', () => !!cfg.overlay);
ipcMain.handle('win:setOverlay', (_e, on) => setOverlay(on));
ipcMain.handle('win:show', () => { if (win) { if (cfg.overlay) win.showInactive(); else win.show(); } });
ipcMain.handle('win:hide', () => { if (win) win.hide(); });
ipcMain.handle('win:place', (_e, p) => {
  if (!win) return null;
  const wa = screen.getDisplayMatching(win.getBounds()).workArea;
  const [cw, ch] = win.getSize();
  const width = Math.min(+p?.width || cw, wa.width), height = Math.min(+p?.height || ch, wa.height), m = +p?.margin || 0;
  const a = p?.anchor || 'top_right';
  const x = a.endsWith('left') ? wa.x + m : a === 'center' ? wa.x + (wa.width - width) / 2 : wa.x + wa.width - width - m;
  const y = a.startsWith('bottom') ? wa.y + wa.height - height - m : a === 'center' ? wa.y + (wa.height - height) / 2 : wa.y + m;
  win.setBounds({ x: Math.round(x), y: Math.round(y), width, height });
  return { width, height };
});
ipcMain.handle('hotkey:register', (_e, accel) => {
  accel = String(accel || 'Alt+Shift+M');
  if (hotkey === accel) return true;
  let ok = false; try { ok = globalShortcut.register(accel, toggleShown); } catch { ok = false; }
  if (!ok) return false; // keep the old key if the new one is taken
  if (hotkey && hotkey !== accel) { try { globalShortcut.unregister(hotkey); } catch { /* gone */ } }
  hotkey = accel; return true;
});
ipcMain.handle('notify', (_e, body) => { if (Notification.isSupported()) new Notification({ title: 'Tarkov Buddi', body: String(body || '').slice(0, 300), ...(icon ? { icon } : {}) }).show(); });
ipcMain.handle('icon:set', (_e, dataUrl) => {
  if (!/^data:image\/png;base64,/.test(String(dataUrl)) || dataUrl.length > 400000) return false;
  icon = nativeImage.createFromDataURL(dataUrl);
  if (win) win.setIcon(icon);
  buildTray();
  return true;
});

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });
app.on('before-quit', () => { quitting = true; rememberBounds(); });
app.on('will-quit', () => { globalShortcut.unregisterAll(); stash.shutdown(); });
app.on('window-all-closed', () => app.quit());

app.whenReady().then(() => {
  loadCfg();
  protocol.handle('app', (req) => {
    const u = new URL(req.url);
    if (u.host !== 'board') return new Response('Not found', { status: 404 });
    const file = path.normalize(path.join(RENDERER, decodeURIComponent(u.pathname)));
    if (!file.startsWith(RENDERER + path.sep)) return new Response('Forbidden', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
  win = createWindow();
  applyLoginItem(); watchGame();
  stash.setup(() => (win && !win.isDestroyed() ? win : null));
  if (app.isPackaged) {
    try {
      const { autoUpdater } = require('electron-updater');
      autoUpdater.autoInstallOnAppQuit = true;
      const tell = (d) => { if (win && !win.isDestroyed()) win.webContents.send('update:state', d); };
      autoUpdater.on('update-available', (i) => tell({ state: 'downloading', version: i && i.version }));
      autoUpdater.on('update-downloaded', (i) => { updReady = i && i.version; tell({ state: 'ready', version: updReady }); });
      autoUpdater.on('error', () => tell({ state: 'error' }));
      const check = () => autoUpdater.checkForUpdates().catch(() => null);
      check(); setInterval(check, 10 * 60000);
      // newer than the one already downloaded? (several releases can come out while the app is open)
      const newer = (a, b) => { const p = (v) => String(v || '0').split('.').map((n) => +n || 0); const x = p(a), y = p(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
      // Install: look once more first, and if an even newer version is out, download that one and install it instead,
      // so one install always brings you fully up to date
      let installing = false;
      ipcMain.handle('update:install', async () => {
        if (!updReady || installing) return;
        installing = true;
        try {
          const r = await autoUpdater.checkForUpdates();
          const latest = r && r.updateInfo && r.updateInfo.version;
          if (latest && newer(latest, updReady)) { tell({ state: 'downloading', version: latest }); if (r.downloadPromise) await r.downloadPromise; updReady = latest; }
        } catch { /* offline: install the one we have */ }
        quitting = true; autoUpdater.quitAndInstall(true, true);
      });
      ipcMain.handle('update:get', () => (updReady ? { state: 'ready', version: updReady } : null));
    } catch { /* updater missing */ }
  }
});
