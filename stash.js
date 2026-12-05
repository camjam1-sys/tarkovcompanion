// Stash helper, main-process side: a hotkey reads the screen around the cursor, a small card
// pops up beside the item, and Tarkov.dev data (prices, hideout, quest hand-ins) is fetched and cached.
// The screen is only looked at: nothing touches the game's files or memory.
const { app, BrowserWindow, ipcMain, globalShortcut, desktopCapturer, screen, nativeImage, net } = require('electron');
const path = require('path');
const fs = require('fs');

const HOTKEY = 'Alt+Shift+I';
let getBoard = () => null; // the board window (it matches the item and builds the card)
let card = null, cardTimer = null, lastPt = null, busy = false, ocrWorker = null, ocrReady = false;

/* ---------- text reading ---------- */
async function reader() {
  if (ocrWorker) return ocrWorker;
  const { createWorker, PSM } = require('tesseract.js');
  ocrWorker = await createWorker('eng', 1, { cachePath: path.join(app.getPath('userData'), 'ocr') });
  await ocrWorker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
  ocrReady = true;
  return ocrWorker;
}
function wordsOf(data) {
  if (Array.isArray(data.words) && data.words.length) return data.words;
  const out = [];
  (data.blocks || []).forEach((b) => (b.paragraphs || []).forEach((p) => (p.lines || []).forEach((l) => (l.words || []).forEach((w) => out.push(w)))));
  return out;
}
// enlarge a crop and turn it into dark-on-light text: 'a' inverts, 'b' keeps only bright pixels
function prep(crop, f, treat) {
  const s = crop.getSize();
  const big = crop.resize({ width: Math.max(1, Math.round(s.width * f)), height: Math.max(1, Math.round(s.height * f)), quality: 'best' });
  const z = big.getSize(), bmp = Buffer.from(big.toBitmap());
  for (let i = 0; i < bmp.length; i += 4) {
    const g = 0.114 * bmp[i] + 0.587 * bmp[i + 1] + 0.299 * bmp[i + 2];
    const v = treat === 'a' ? 255 - g : g > 120 ? 0 : 255;
    bmp[i] = bmp[i + 1] = bmp[i + 2] = v; bmp[i + 3] = 255;
  }
  return nativeImage.createFromBitmap(bmp, { width: z.width, height: z.height }).toPNG();
}
// Reads the tooltip area beside the cursor and the label area above it. Coordinates are screen pixels.
async function scanAt(img, cx, cy) {
  const size = img.getSize(), W = size.width, H = size.height;
  const full = img.toBitmap(); // BGRA, for the tooltip-background check
  const gray = (x, y) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= W || y >= H) return null; const i = (y * W + x) * 4; return 0.114 * full[i] + 0.587 * full[i + 1] + 0.299 * full[i + 2]; };
  const darkRing = (x0, y0, x1, y1, pad = 4) => { let s = 0, n = 0; for (let x = x0 - pad; x < x1 + pad; x++) for (const y of [y0 - pad, y0 - 2, y1 + 2, y1 + pad]) { const g = gray(x, y); if (g != null) { s += g; n++; } } return n > 0 && s / n < 14; };
  const cell = (63 * H) / 1080, f = (3 * 1080) / H;
  const clip = (b) => { const x = Math.max(0, Math.round(b[0])), y = Math.max(0, Math.round(b[1])); return { x, y, width: Math.max(1, Math.min(W, Math.round(b[2])) - x), height: Math.max(1, Math.min(H, Math.round(b[3])) - y) }; };
  const boxes = [clip([cx - 0.5 * cell, cy - 0.5 * cell, cx + 7 * cell, cy + 1.6 * cell]), clip([cx - 1.5 * cell, cy - 3.2 * cell, cx + 4.5 * cell, cy + 0.4 * cell])];
  const w = await reader();
  const passes = [];
  for (const box of boxes) {
    const crop = img.crop(box);
    for (const treat of ['a', 'b']) {
      const { data } = await w.recognize(prep(crop, f, treat), {}, { text: true, blocks: true });
      passes.push(wordsOf(data).filter((x) => x && x.text && String(x.text).trim() && (x.confidence == null || x.confidence > 20)).map((x) => {
        const X0 = box.x + x.bbox.x0 / f, Y0 = box.y + x.bbox.y0 / f, X1 = box.x + x.bbox.x1 / f, Y1 = box.y + x.bbox.y1 / f;
        return { text: String(x.text).trim(), x0: X0, y0: Y0, x1: X1, y1: Y1, dark: darkRing(X0, Y0, X1, Y1) };
      }));
    }
  }
  return { passes, cell, cursor: { x: cx, y: cy } };
}

/* ---------- the pop-up card ---------- */
function ensureCard() {
  if (card && !card.isDestroyed()) return card;
  card = new BrowserWindow({ width: 360, height: 140, frame: false, transparent: true, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
    alwaysOnTop: true, skipTaskbar: true, focusable: false, show: false, hasShadow: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  card.setAlwaysOnTop(true, 'screen-saver');
  card.setIgnoreMouseEvents(true);
  card.loadURL('app://board/card.html');
  return card;
}
function placeCard(h) {
  if (!card || card.isDestroyed() || !lastPt) return;
  const wa = screen.getDisplayNearestPoint(lastPt).workArea, w = 360;
  h = Math.max(60, Math.min(Math.round(h || card.getBounds().height), 600));
  let x = lastPt.x + 28, y = lastPt.y + 28;
  if (x + w > wa.x + wa.width) x = lastPt.x - w - 16;
  if (y + h > wa.y + wa.height) y = wa.y + wa.height - h - 8;
  card.setBounds({ x: Math.round(Math.max(wa.x, x)), y: Math.round(Math.max(wa.y, y)), width: w, height: h });
}
function showCard(data) {
  const c = ensureCard();
  const send = () => c.webContents.send('card:data', data);
  if (c.webContents.isLoading()) c.webContents.once('did-finish-load', send); else send();
  placeCard();
  c.showInactive();
  c.setAlwaysOnTop(true, 'screen-saver');
  clearTimeout(cardTimer);
  cardTimer = setTimeout(() => { if (card && !card.isDestroyed()) card.hide(); }, data && data.state === 'reading' ? 20000 : 9000);
}

async function onHotkey() {
  if (busy) return;
  const board = getBoard();
  if (!board) return;
  busy = true;
  try {
    const pt = screen.getCursorScreenPoint(); lastPt = pt;
    if (card && !card.isDestroyed()) card.hide();
    await new Promise((r) => setTimeout(r, 60)); // let the old card disappear before looking at the screen
    const d = screen.getDisplayNearestPoint(pt);
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor) } });
    const src = sources.find((s) => String(s.display_id) === String(d.id)) || sources[0];
    if (!src) throw new Error('the screen could not be captured');
    const img = src.thumbnail, sc = img.getSize().width / d.bounds.width;
    showCard({ state: 'reading', first: !ocrReady });
    const res = await scanAt(img, (pt.x - d.bounds.x) * sc, (pt.y - d.bounds.y) * sc);
    board.webContents.send('stash:scan', res);
  } catch (e) {
    showCard({ state: 'error', note: 'The stash helper could not read the screen: ' + (e && e.message || e) });
  } finally { busy = false; }
}

/* ---------- Tarkov.dev data, cached for an hour ---------- */
const mem = {};
const prettify = (s) => String(s || '').replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
async function stashData(mode) {
  mode = mode === 'pve' ? 'pve' : 'regular';
  const file = path.join(app.getPath('userData'), `stash-${mode}.json`);
  if (mem[mode] && Date.now() - mem[mode].at < 3600e3) return mem[mode];
  let cached = null;
  try { cached = JSON.parse(await fs.promises.readFile(file, 'utf8')); if (Date.now() - cached.at < 3600e3) return (mem[mode] = cached); } catch { /* none */ }
  const get = async (f) => { const r = await net.fetch(`https://json.tarkov.dev/${mode}/${f}`); if (!r.ok) throw new Error(`Tarkov.dev answered ${r.status} for ${f}`); const j = await r.json(); return j.data || j; };
  try {
    const [items, itemsEn, tradersEn, hideout, hideoutEn, tasks, tasksEn] = await Promise.all(['items', 'items_en', 'traders_en', 'hideout', 'hideout_en', 'tasks', 'tasks_en'].map((f) => get(f).catch((e) => (f.endsWith('_en') ? {} : Promise.reject(e)))));
    const T = (k) => itemsEn[k], TR = (id) => tradersEn[id + ' Nickname'] || '';
    const out = { at: Date.now(), mode, flea: { min: 15, ro: 0.05, rr: 0.05 }, items: [], hideout: [], taskItems: [] };
    const fm = items.fleaMarket; if (fm) out.flea = { min: +fm.minPlayerLevel || 15, ro: +fm.sellOfferFeeRate || 0.05, rr: +fm.sellRequirementFeeRate || 0.05 };
    for (const it of Object.values(items.items || {})) {
      const types = it.types || [];
      if (types.includes('preset')) continue;
      const n = T(it.id + ' Name') || '', s = T(it.id + ' ShortName') || '';
      if (!n && !s) continue;
      const sell = (it.sellToTrader || []).filter((x) => x && x.trader && +x.priceRUB > 0).map((x) => [TR(x.trader) || 'Trader', Math.round(+x.priceRUB)]).sort((a, b) => b[1] - a[1]);
      out.items.push({ id: it.id, n, s, w: +it.width || 1, h: +it.height || 1, base: +it.basePrice || 0, low: +it.lastLowPrice || 0, avg: +it.avg24hPrice || 0, noFlea: types.includes('noFlea'), minFlea: +it.minLevelForFlea || 0, sell });
    }
    for (const st of Object.values(hideout || {})) {
      if (!st || !Array.isArray(st.levels)) continue;
      out.hideout.push({ id: st.id, name: hideoutEn[st.name] || prettify(st.normalizedName), levels: st.levels.map((L) => ({ l: +L.level, req: (L.itemRequirements || []).map((r) => [r.item && r.item.id ? r.item.id : r.item, +r.count || 1, !!(r.attributes && (r.attributes.foundInRaid === true || r.attributes.foundInRaid === 'true'))]) })) });
    }
    out.hideout.sort((a, b) => a.name.localeCompare(b.name));
    for (const t of Object.values(tasks.tasks || tasks || {})) {
      if (!t || !Array.isArray(t.objectives)) continue;
      const tn = tasksEn[t.id + ' name'] || tasksEn[t.name] || t.name || '';
      for (const o of t.objectives) if ((o.type === 'giveItem' || o.type === 'plantItem') && Array.isArray(o.items) && o.items.length && !o.optional)
        out.taskItems.push({ t: t.id, tn, o: o.id, n: +o.count || 1, fir: !!o.foundInRaid, items: o.items.map((x) => (x && x.id) || x) });
    }
    mem[mode] = out;
    try { await fs.promises.writeFile(file, JSON.stringify(out)); } catch { /* not fatal */ }
    return out;
  } catch (e) {
    if (cached) return (mem[mode] = { ...cached, stale: true });
    throw e;
  }
}

function setup(boardGetter) {
  getBoard = boardGetter;
  ipcMain.handle('stash:data', (_e, mode) => stashData(mode));
  ipcMain.handle('stash:show', (_e, data) => showCard(data));
  ipcMain.handle('stash:test', async (_e, bytes, x, y) => scanAt(nativeImage.createFromBuffer(Buffer.from(bytes)), +x, +y));
  ipcMain.handle('stash:hotkey', () => (globalShortcut.isRegistered(HOTKEY) ? HOTKEY : ''));
  ipcMain.handle('card:size', (_e, h) => placeCard(h));
  try { globalShortcut.register(HOTKEY, onHotkey); } catch { /* taken by another app */ }
}
function shutdown() { if (ocrWorker) ocrWorker.terminate().catch(() => {}); ocrWorker = null; }

module.exports = { setup, shutdown, HOTKEY };
