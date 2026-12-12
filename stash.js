// Stash helper, main-process side: a hotkey reads the screen around the cursor, a small card
// pops up beside the item, and Tarkov.dev data (prices, hideout, quest hand-ins) is fetched and cached.
// The screen is only looked at: nothing touches the game's files or memory.
const { StashMatch } = require('./renderer/stash-match.js');
const { findPlane } = require('./plane');
const { app, BrowserWindow, ipcMain, globalShortcut, desktopCapturer, screen, nativeImage, net } = require('electron');
const path = require('path');
const fs = require('fs');

const HOTKEY = 'Alt+Shift+I';
let cardOff = false; // the floating card can be turned off (look at the app on a second monitor instead)
let hotkey = HOTKEY; // the item hotkey in use (can be changed in Settings)
let getBoard = () => null; // the board window (it matches the item and builds the card)
let card = null, cardTimer = null, lastPt = null, busy = false, ocrWorker = null, ocrReady = false;

/* ---------- text reading ---------- */
/* Tesseract's English models ship with the app (ocr/best and ocr/fast), so the reader works without downloading
   anything. Only if a shipped file can't be used is it downloaded (and cached). A reader that fails reports the
   error instead of crashing the app (a dropped connection used to show a crash box). */
const OCR_DIR = path.join(__dirname, 'ocr');
const ocrErr = (e) => console.error('text reader:', e && e.message || e);
// The reader's threads can't read inside the app's archive, so the shipped model is copied out to the app's data
// folder once (and again if it was damaged); the reader loads it from there.
async function langDir(kind) {
  const dst = path.join(app.getPath('userData'), 'ocr-pack', kind), f = path.join(dst, 'eng.traineddata.gz'), src = path.join(OCR_DIR, kind, 'eng.traineddata.gz');
  const buf = await fs.promises.readFile(src);
  try { const st = await fs.promises.stat(f); if (st.size === buf.length) return dst; } catch { /* not copied yet */ }
  await fs.promises.mkdir(dst, { recursive: true });
  await fs.promises.writeFile(f + '.part', buf); await fs.promises.rename(f + '.part', f);
  return dst;
}
const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('took too long')), ms))]);
async function makeWorker(fast) {
  const { createWorker } = require('tesseract.js');
  const kind = fast ? 'fast' : 'best';
  const tries = [
    async () => ({ langPath: await langDir(kind), cachePath: path.join(app.getPath('userData'), fast ? 'ocr-fast' : 'ocr'), cacheMethod: 'none' }),
    async () => (fast ? { langPath: 'https://tessdata.projectnaptha.com/4.0.0_fast', cachePath: path.join(app.getPath('userData'), 'ocr-fast') } : { cachePath: path.join(app.getPath('userData'), 'ocr') }),
    ...(fast ? [async () => ({ cachePath: path.join(app.getPath('userData'), 'ocr') })] : []),
  ];
  let last;
  for (const t of tries) { try { return await within(createWorker('eng', 1, { ...(await t()), errorHandler: ocrErr }), 60000); } catch (e) { last = e; ocrErr(e); } }
  throw new Error('the text reader could not start (' + (last && last.message || last) + ')');
}
async function reader() {
  if (ocrWorker) return ocrWorker;
  const { PSM } = require('tesseract.js');
  ocrWorker = await makeWorker(false);
  await ocrWorker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
  ocrReady = true;
  return ocrWorker;
}
/* The stash read runs many passes; out of raid several readers do them side by side (more memory, much quicker).
   In raid the app keeps to the one shared reader, and the extra ones are closed to give memory back to the game. */
let stashPool = null, lowUse = false, scansRunning = 0, shrinkLater = false;
const poolWant = () => (lowUse ? 1 : Math.max(2, Math.min(8, (require('os').cpus() || []).length - 1)));
async function readerPool() {
  const { PSM } = require('tesseract.js');
  if (!stashPool) { const ws = []; let next = 0; stashPool = { all: ws, pick: () => ws[next++ % ws.length] }; }
  const want = poolWant() - stashPool.all.length;
  if (want > 0) {
    // started side by side, with Tesseract's "fast" English model (2-3x quicker on stash labels than the default
    // "best" one, kept in its own cache folder); if it can't be downloaded, the default model is used
    const make = async () => {
      const w = await makeWorker(true);
      await w.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT }); return w;
    };
    const made = await Promise.all(Array.from({ length: want }, make));
    for (const w of made) { if (stashPool.all.length < poolWant()) stashPool.all.push(w); else w.terminate().catch(() => {}); }
  }
  return stashPool;
}
function shrinkPool() {
  if (!stashPool || !stashPool.all.length) return;
  if (scansRunning) { shrinkLater = true; return; } // a scan is using them: close them when it's done
  shrinkLater = false; stashPool.all.splice(lowUse ? 1 : poolWant()).forEach((w) => w.terminate().catch(() => {}));
}
/* on (a raid started): stay light; off (out of raid): get the readers ready so the next stash scan starts at once */
function setLowUse(on) {
  lowUse = !!on;
  if (lowUse) { shrinkPool(); iconMem.clear(); }
  else setTimeout(() => { if (!lowUse) readerPool().catch(() => {}); }, 4000);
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
    const v = treat === 'a' ? 255 - g : g > (treat === 'c' ? 150 : 120) ? 0 : 255;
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
  // The hover tooltip itself: find its black box near the cursor (the game draws it above or below)
  // and read it as one clean line. This is the most reliable reading, so it goes in as its own pass.
  try {
    const tb = findTooltip(gray, W, H, cx, cy, cell);
    if (tb) {
      const lw = await lineReader(), tf = (4 * 1080) / H;
      const { data } = await lw.recognize(prep(img.crop(clip([tb[0] + 2, tb[1] + 2, tb[2] - 1, tb[3] - 1])), tf, 'a'));
      const text = String((data && data.text) || '').replace(/\s+/g, ' ').trim();
      if (text) passes.unshift([{ text, x0: tb[0], y0: tb[1], x1: tb[2], y1: tb[3], dark: true, tip: true }]);
    }
  } catch { /* fall back to the other readings */ }
  return { passes, cell, cursor: { x: cx, y: cy } };
}

// A near-black rectangle about one text line tall, starting within reach of the cursor.
function findTooltip(gray, W, H, cx, cy, c) {
  const D = (x, y) => { const g = gray(x, y); return g != null && g < 14; };
  const x0 = Math.max(0, Math.round(cx - 0.6 * c)), x1 = Math.min(W, Math.round(cx + 2.2 * c));
  const y0 = Math.max(0, Math.round(cy - 1.6 * c)), y1 = Math.min(H, Math.round(cy + 1.4 * c));
  const need = Math.round(1.2 * c);
  for (let y = y0; y < y1; y++) {
    let run = 0, start = -1;
    for (let x = x0; x < x1 && run < need; x++) { if (D(x, y)) { if (!run) start = x; run++; } else run = 0; }
    if (run < need) continue;
    let L = start; while (L > 0 && D(L - 1, y)) L--;
    let R = start; while (R < W - 1 && (D(R + 1, y) || D(Math.min(W - 1, R + 3), y))) R++;
    const darkRow = (yy) => { let n = 0, k = 0; for (let x = L; x < R; x += 3) { k++; if (D(x, yy)) n++; } return n > 0.85 * k; };
    let T = y; while (T > 0 && darkRow(T - 1)) T--;
    let B = y; while (B < H - 1 && (darkRow(B + 1) || (B - y < 0.6 * c && D(L + 1, B + 1) && D(R - 1, B + 1)))) B++;
    const h = B - T, w = R - L;
    if (h >= 0.25 * c && h <= 1.0 * c && w >= 1.2 * c && w <= 8 * c) return [L, T, R, B];
  }
  return null;
}

/* ---------- the in-raid extract list (double-press O), read from a screenshot ---------- */
let lineWorker = null;
async function lineReader() {
  if (lineWorker) return lineWorker;
  const { PSM } = require('tesseract.js');
  lineWorker = await makeWorker(false);
  await lineWorker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE });
  return lineWorker;
}
/* A trader's Tasks tab: the list on the left tints each quest by state. Yellow-brown = started, blue = completed,
   plain grey = not started, grey with diagonal stripes = an operational (temporary) task, which isn't a quest.
   Returns [{ title, state: 'started' | 'completed' | 'notstarted' }]. */
async function readTraderTasks(img) {
  const { width: W, height: H } = img.getSize(), k = H / 1080, b = img.toBitmap();
  const x0 = Math.round(420 * k), x1 = Math.round(550 * k), ytop = Math.round(355 * k), ybot = Math.round(1030 * k);
  const kind = (y) => {
    let r = 0, g = 0, bl = 0, s2 = 0, n = 0;
    for (let x = x0; x < x1; x += 2) { const i = (y * W + x) * 4, R = b[i + 2], G = b[i + 1], B = b[i]; r += R; g += G; bl += B; s2 += (R + G + B) ** 2; n++; }
    r /= n; g /= n; bl /= n; const m = r + g + bl, sd = Math.sqrt(Math.max(0, s2 / n - m * m)) / 3;
    if (sd > 12 && m / 3 > 25) return 'operational';
    if (r - bl > 12 && r >= g && g > bl) return 'started';
    if (bl - r > 10 && g - r > 6) return 'completed';
    if (Math.abs(r - g) < 7 && Math.abs(g - bl) < 7 && m / 3 > 14 && m / 3 < 70) return 'notstarted';
    return '';
  };
  const rows = []; let cur = null;
  for (let y = ytop; y < ybot; y++) {
    const c = kind(y);
    if (cur && c === cur.c) { cur.y1 = y; continue; }
    if (cur && cur.y1 - cur.y0 >= 40 * k) rows.push(cur);
    cur = c ? { c, y0: y, y1: y } : null;
  }
  if (cur && cur.y1 - cur.y0 >= 40 * k) rows.push(cur);
  if (rows.filter((r) => r.c !== 'operational').length < 2) return null;
  const w = await lineReader(), out = [];
  for (const r of rows) {
    if (r.c === 'operational') continue;
    const box = { x: Math.round(55 * k), y: Math.round(r.y0 + 6 * k), width: Math.round(495 * k), height: Math.max(10, Math.round(r.y1 - r.y0 - 12 * k)) };
    const { data } = await w.recognize(prep(img.crop(box), 2.5 / k, 'a'));
    const title = String(data.text || '').replace(/[\r\n]+/g, ' ').replace(/^[^A-Za-z0-9"']+/, '').replace(/\s+/g, ' ').trim();
    if (title.length >= 3) out.push({ title, state: r.c });
  }
  return out;
}
/* Money totals: the top right of the character screen and the trader screen show roubles, euros and dollars,
   left to right ("₽ 7 046 996  € 7 055  $ 9 084"). Returns { rub, eur, usd } or null. */
function parseMoney(t) {
  const m = /(\d[\d ,.]{0,14}?)\s*[€E]\s*(\d[\d ,.]{0,12}?)\s*[$S]\s*(\d[\d ,.]{0,12})/.exec(String(t || ''));
  if (!m) return null;
  const n = (x) => +String(x).replace(/[^\d]/g, '');
  const rub = n(m[1]), eur = n(m[2]), usd = n(m[3]);
  return rub < 1e11 && eur < 1e9 && usd < 1e9 ? { rub, eur, usd } : null;
}
async function readMoney(img) {
  const { width: W, height: H } = img.getSize(), w = await lineReader();
  for (const [a, b, c, d] of [[0.82, 0.04, 1, 0.075], [0.68, 0.085, 0.86, 0.12]]) {
    const box = { x: Math.round(a * W), y: Math.round(b * H), width: Math.round((c - a) * W), height: Math.round((d - b) * H) };
    try { const { data } = await w.recognize(prep(img.crop(box), 3 * 1080 / H, 'a')); const m = parseMoney(data.text); if (m) return m; } catch { /* next */ }
  }
  return null;
}
/* Spectating a squadmate after you died: the screen gets white corner brackets and their name sits bottom left next to
   their portrait. A cheap pixel check for the brackets first, then read only the name. */
function readSpectate(img) {
  const { width: W, height: H } = img.getSize(), k = H / 1080, x0 = Math.max(0, Math.round((W - (16 / 9) * H) / 2));
  const bmp = img.toBitmap(), px = (x, y) => { const i = (Math.round(y) * W + Math.round(x)) * 4; return 0.114 * bmp[i] + 0.587 * bmp[i + 1] + 0.299 * bmp[i + 2]; };
  const lineH = (ya, yb, xa, xb) => { for (let y = ya; y <= yb; y++) { let n = 0, t = 0; for (let x = xa; x <= xb; x += 2) { t++; if (px(x, y) > 185) n++; } if (n / t > 0.8) return true; } return false; };
  const lineV = (xa, xb, ya, yb) => { for (let x = xa; x <= xb; x++) { let n = 0, t = 0; for (let y = ya; y <= yb; y += 2) { t++; if (px(x, y) > 185) n++; } if (n / t > 0.8) return true; } return false; };
  const X = (v) => Math.round(x0 + v * k), Y = (v) => Math.min(H - 1, Math.round(v * k));
  // bottom-left bracket: a line along the bottom and one up the left side
  if (!lineH(Y(1010), Y(1024), X(75), X(300))) return null;
  if (!lineV(X(56), X(68), Y(780), Y(1005))) return null;
  return { box: { x: X(126), y: Y(962), width: Math.round(330 * k), height: Math.round(42 * k) }, k };
}
/* A gun's inspect window (right-click a gun → Inspect): its title, its stats and a grid of attachment tiles, each
   labelled with the part's short name. Tiles sit on the panel's near-black background, so they're found from that:
   a tile's top edge is a solid line of its width with background just above it, and its two sides run down. */
function buildTiles(img) {
  const { width: W, height: H } = img.getSize(), b = img.toBitmap();
  const bg = (x, y) => { const i = (y * W + x) * 4; return Math.abs(b[i + 2] - 17) + Math.abs(b[i + 1] - 18) + Math.abs(b[i] - 18) <= 12; };
  const tops = [];
  for (let y = 1; y < H; y++) {
    for (let x = 0; x < W;) {
      if (bg(x, y)) { x++; continue; }
      const x0 = x; while (x < W && !bg(x, y)) x++;
      const l = x - x0; if (l < 30 || l > 200) continue;
      let clear = true; for (let xx = x0; xx < x0 + l; xx += 3) if (!bg(xx, y - 1)) { clear = false; break; }
      if (clear) tops.push([y, x0, l]);
    }
  }
  const lens = {}; tops.forEach((t) => { lens[t[2]] = (lens[t[2]] || 0) + 1; });
  const w = +Object.keys(lens).sort((a, c) => lens[c] - lens[a])[0] || 0; if (!w) return { w: 0, tiles: [] };
  const side = (x, y) => { let n = 0, t = 0; for (let yy = y; yy < Math.min(H, y + w - 4); yy += 3) { t++; if (!bg(x, yy)) n++; } return t && n / t >= 0.8; };
  const tiles = [];
  for (const [y, x, l] of tops) {
    if (Math.abs(l - w) > 2 || !side(x, y) || !side(Math.min(W - 1, x + w - 1), y)) continue;
    if (tiles.some((t) => Math.abs(t.x - x) <= 3 && Math.abs(t.y - y) <= 3)) continue;
    tiles.push({ x, y });
  }
  tiles.sort((a, c) => a.y - c.y || a.x - c.x);
  return { w, tiles };
}
async function readBuild(img) {
  const { width: W } = img.getSize(), { w, tiles } = buildTiles(img);
  if (tiles.length < 3) return { error: "no attachment grid found: use a screenshot of the gun's inspect window" };
  const top = Math.min(...tiles.map((t) => t.y)), lw = await lineReader();
  // each tile's label: the strip along its top, bright text kept (dim labels too: the cut-off follows the tile's own shade)
  const labels = [];
  for (const t of tiles) {
    const box = { x: t.x + 2, y: t.y + 2, width: w - 4, height: Math.max(8, Math.round(w * 0.25) - 2) }, strip = img.crop(box), sb = strip.toBitmap(), g = [];
    for (let i = 0; i < sb.length; i += 4) g.push(0.114 * sb[i] + 0.587 * sb[i + 1] + 0.299 * sb[i + 2]);
    const srt = g.slice().sort((a, c) => a - c), med = srt[srt.length >> 1], hi = srt[Math.floor(srt.length * 0.99)];
    if (hi - med < 22) { labels.push({ t: '', row: t.y, x: t.x }); continue; } // nothing written on it
    // cut-off halfway between the tile's own shade and its brightest text, so faint (greyed) labels read too
    const txt = ((await lw.recognize(grayPng(strip, 5, med + (hi - med) * 0.45), {}, { text: true })).data.text || '').replace(/[\r\n]+/g, ' ').trim();
    labels.push({ t: txt, row: t.y, x: t.x });
  }
  // the title (top line) and the stats (each value on the same line as its name, far right)
  // only the inspect window: it sits around the attachment grid (a full-screen screenshot has the HUD and more above it)
  const gx0 = Math.min(...tiles.map((t) => t.x)), gx1 = Math.max(...tiles.map((t) => t.x)) + w, gw = gx1 - gx0;
  const cx = Math.max(0, Math.round(gx0 - gw * 0.12)), cw = Math.min(W - cx, Math.round(gw * 1.24)), cy = Math.max(0, Math.round(top - gw * 1.6)), ch = top - cy;
  const r = await (await reader()).recognize(grayPng(img.crop({ x: cx, y: cy, width: cw, height: ch }), 2, 110), {}, { text: true, blocks: true });
  const words = wordsOf(r.data).map((x) => ({ t: String(x.text || ''), x: x.bbox.x0, y: (x.bbox.y0 + x.bbox.y1) / 2, h: x.bbox.y1 - x.bbox.y0 }));
  const lineOf = (re) => { const a = words.find((x) => re.test(x.t)); return a ? words.filter((x) => Math.abs(x.y - a.y) < a.h * 0.7).sort((p, q) => p.x - q.x) : null; };
  const num = (re) => { const L = lineOf(re); if (!L) return null; const v = L.map((x) => x.t.replace(/[^\d.]/g, '')).filter((x) => /\d/.test(x)).pop(); return v ? parseFloat(v) : null; };
  let ergo = num(/^ERGONOMICS$/i); if (ergo != null && ergo > 100 && !/\./.test(String(ergo))) ergo = ergo / 10; // a lost decimal point (53.7 read as 537)
  const vert = num(/^VERTICAL$/i), horiz = num(/^HORIZONTAL$/i);
  // every line of text in the window; the app picks the one that names a gun (the title)
  const lines = []; words.filter((x) => x.t.trim()).sort((p, q) => p.y - q.y).forEach((x) => { const L = lines.find((l) => Math.abs(l.y - x.y) < x.h * 0.7); if (L) L.w.push(x); else lines.push({ y: x.y, w: [x] }); });
  const texts = lines.map((l) => l.w.sort((p, q) => p.x - q.x).map((x) => x.t).join(' ')).filter((t) => t.length >= 6);
  return { title: texts[0] || '', lines: texts.slice(0, 40), ergo, vert, horiz, labels };
}
function grayPng(crop, f, th) { // th: keep pixels brighter than th as black text; no th: inverted grey
  const s = crop.getSize();
  const big = crop.resize({ width: Math.round(s.width * f), height: Math.round(s.height * f), quality: 'best' });
  const z = big.getSize(), b = Buffer.from(big.toBitmap());
  for (let i = 0; i < b.length; i += 4) { const g = 0.114 * b[i] + 0.587 * b[i + 1] + 0.299 * b[i + 2]; const v = th ? (g > th ? 0 : 255) : 255 - g; b[i] = b[i + 1] = b[i + 2] = v; b[i + 3] = 255; }
  return nativeImage.createFromBitmap(b, { width: z.width, height: z.height }).toPNG();
}
const EXRX = /(EXIT|TRANSIT)\s*[0-9OoQS@]{1,3}[\s._:|-]+(.+)/i;
// Returns { exits:[...], transits:[...] } or null when the list isn't on screen.
async function readExtracts(img) {
  const { width: W, height: H } = img.getSize();
  if (!W || !H) return null;
  const x0 = Math.max(0, Math.round(W - 0.56 * H)), x1 = Math.min(W, Math.round(W - 0.12 * H));
  const panel = img.crop({ x: x0, y: Math.round(0.05 * H), width: x1 - x0, height: Math.round(0.7 * H) });
  const w = await reader();
  const quick = await w.recognize(grayPng(panel, 1.5), {}, { text: true });
  if (!/(EXIT|TRANSIT)\s*[0-9OoQS@]/i.test(quick.data.text || '')) return null;
  const lw = await lineReader();
  const exits = new Map(), transits = new Map();
  const rowH = Math.round(0.04 * H), step = Math.max(4, Math.round(0.016 * H)), f = (3 * 1080) / H;
  for (let y = Math.round(0.055 * H); y < Math.round(0.75 * H); y += step) {
    const strip = img.crop({ x: x0, y, width: x1 - x0, height: Math.min(rowH, H - y) });
    for (const th of [120, 0]) {
      const t = ((await lw.recognize(grayPng(strip, f, th), {}, { text: true })).data.text || '').trim();
      const m = EXRX.exec(t);
      if (!m) continue;
      const name = m[2].replace(/[|~_“”"'`]+/g, ' ').replace(/\s{2,}/g, ' ').replace(/[\s:;.,-]+$/, '').trim();
      if (name.length < 3) continue;
      const bag = /^transit/i.test(m[1]) ? transits : exits;
      const k = name.toLowerCase().replace(/[^a-z0-9]+/g, '');
      bag.set(k, (bag.get(k) || []).concat(name));
    }
  }
  const pick = (bag) => [...bag.values()].map((v) => v.sort((a, b) => v.filter((x) => x === b).length - v.filter((x) => x === a).length)[0]);
  return { exits: pick(exits), transits: pick(transits) };
}

/* Station icons: a 24x24 normalised picture of each icon's white glyph. Built-in ones ship with the app;
   any station read from the bar adds or refreshes its icon on this computer. */
const ICON_R = 22, ICON_N = 24;
let iconLib = null;
const iconFile = () => path.join(app.getPath('userData'), 'hideout-icons.json');
function icons() {
  if (iconLib) return iconLib;
  iconLib = {};
  try { Object.assign(iconLib, JSON.parse(fs.readFileSync(path.join(__dirname, 'renderer', 'data', 'hideout-icons.json'), 'utf8')).icons); } catch { /* none */ }
  try { Object.assign(iconLib, JSON.parse(fs.readFileSync(iconFile(), 'utf8'))); } catch { /* none yet */ }
  return iconLib;
}
// centre of the glyph's bright pixels near a guess (ignores the level number at lower right and the power bolt at upper left)
function glyphCentre(g, cx, cy, s, xmax) {
  let sx = 0, sy = 0, n = 0;
  for (let y = Math.floor(cy - 30 * s); y < cy + 30 * s; y++) for (let x = Math.floor(cx - 30 * s); x < cx + 30 * s; x++) {
    if (x > xmax || (x > cx + 6 * s && y > cy + 10 * s) || (x < cx - 14 * s && y < cy - 14 * s)) continue;
    const v = g(x, y); if (v != null && v > 150) { sx += x; sy += y; n++; }
  }
  return n > 20 ? [sx / n, sy / n] : [cx, cy];
}
function iconSig(g, cx, cy, s, xmax = Infinity) {
  [cx, cy] = glyphCentre(g, cx, cy, s, xmax);
  const r = ICON_R * s, x0 = cx - r, y0 = cy - r, step = (2 * r) / ICON_N, d = Math.max(1, step / 3), v = [];
  for (let j = 0; j < ICON_N; j++) for (let i = 0; i < ICON_N; i++) {
    if (Math.hypot(i - 11.5, j - 11.5) > 11.5) { v.push(null); continue; }
    let t = 0, n = 0;
    for (let yy = y0 + j * step; yy < y0 + (j + 1) * step; yy += d) for (let xx = x0 + i * step; xx < x0 + (i + 1) * step; xx += d) { const q = g(Math.floor(xx), Math.floor(yy)); if (q != null) { t += q; n++; } }
    v.push(n ? t / n : 0);
  }
  const vals = v.filter((a) => a != null), m = vals.reduce((a, b) => a + b, 0) / vals.length, sd = Math.sqrt(vals.reduce((a, b) => a + (b - m) ** 2, 0) / vals.length) || 1;
  return v.map((a) => (a == null ? 0 : Math.round(((a - m) / sd) * 100)));
}
const iconCorr = (a, b) => { let t = 0; for (let i = 0; i < a.length; i++) t += a[i] * b[i]; return t / 10000 / a.length; };

/* ---------- menu screenshots: the Hideout screen ---------- */
const STATIONS = ['Air Filtering Unit', 'Bitcoin Farm', 'Booze Generator', 'Cultist Circle', 'Gear Rack', 'Generator', 'Gym', 'Hall of Fame', 'Heating', 'Illumination', 'Intelligence Center', 'Lavatory', 'Library', 'Medstation', 'Nutrition Unit', 'Rest Space', 'Scav Case', 'Security', 'Shooting Range', 'Solar Power', 'Stash', 'Vents', 'Water Collector', 'Weapon Rack', 'Workbench'];
async function readHideout(img) {
  const { width: W, height: H } = img.getSize();
  if (!W || !H) return null;
  const k = H / 1080, y0 = Math.round(0.885 * H), f = (2.5 * 1080) / H;
  // 1) the station bar along the bottom: names, with the level number by each icon
  const strip = img.crop({ x: 0, y: y0, width: W, height: Math.round(0.08 * H) });
  const { data } = await (await reader()).recognize(prep(strip, f, 'a'), {}, { text: true, blocks: true });
  const ws = wordsOf(data).filter((w) => w && w.text && String(w.text).trim()).map((w) => ({ t: String(w.text).trim(), x0: w.bbox.x0 / f, x1: w.bbox.x1 / f, y0: y0 + w.bbox.y0 / f, y1: y0 + w.bbox.y1 / f }));
  const names = ws.filter((w) => { const yc = (w.y0 + w.y1) / 2; return yc > 0.912 * H && yc < 0.942 * H; }).sort((a, b) => a.x0 - b.x0);
  const found = [];
  for (let i = 0; i < names.length; i++) {
    if (nrm(names[i].t).length < 2) continue;
    let best = null, txt = '';
    for (let j = i; j < Math.min(names.length, i + 3); j++) {
      if (j > i && names[j].x0 - names[j - 1].x1 > 25 * k) break;
      txt += nrm(names[j].t);
      const hit = STATIONS.find((n) => nrm(n) === txt);
      if (hit) best = { name: hit, j };
    }
    if (best && !found.some((x) => x.name === best.name)) { found.push({ name: best.name, x0: names[i].x0, yc: (names[i].y0 + names[i].y1) / 2 }); i = best.j; }
  }
  if (found.length < 3) return null; // not the Hideout screen
  const bmp = img.toBitmap(), dw = await digitReader(), out = [];
  const g = (x, y) => { if (x < 0 || y < 0 || x >= W || y >= H) return null; const i = (y * W + x) * 4; return 0.114 * bmp[i] + 0.587 * bmp[i + 1] + 0.299 * bmp[i + 2]; };
  const lib = icons(), learned = {};
  for (const st of found) {
    if (st.x0 < 60 * k) continue; // its icon and level are cut off at the screen edge
    let level = null;
    for (const th of [110, 0]) {
      const box = { x: Math.round(st.x0 - 36 * k), y: Math.round(st.yc + 16 * k), width: Math.round(31 * k), height: Math.round(22 * k) };
      const t = ((await dw.recognize(grayPng(img.crop(box), (5 * 1080) / H, th), {}, { text: true })).data.text || '').replace(/[^0-9]/g, '');
      if (t) { level = +t.slice(-1); break; }
    }
    // no number: an orange icon is a station not built yet; "Locked" under the name too
    let tot = 0, org = 0;
    for (let x = Math.max(0, st.x0 - 80 * k); x < st.x0 - 10 * k; x += 2 * k) for (let y = st.yc - 30 * k; y < st.yc + 35 * k; y += 2 * k) {
      const i = (Math.round(y) * W + Math.round(x)) * 4, B = bmp[i], G = bmp[i + 1], R = bmp[i + 2]; tot++;
      if (R > 70 && R - B > 50 && G > 0.3 * R && G < 0.75 * R) org++;
    }
    const orange = tot > 0 && org / tot > 0.2;
    const locked = ws.some((w) => nrm(w.t) === 'locked' && Math.abs(w.x0 - st.x0) < 25 * k && w.y0 > st.yc);
    out.push({ name: st.name, level, orange, locked, from: 'bar' });
    if (!orange && !locked) learned[st.name] = iconSig(g, st.x0 - 46 * k, st.yc, k, st.x0 - 6 * k);
  }
  if (Object.keys(learned).length) { Object.assign(lib, learned); try { const mine = JSON.parse(await fs.promises.readFile(iconFile(), 'utf8').catch(() => '{}')); await fs.promises.writeFile(iconFile(), JSON.stringify(Object.assign(mine, learned))); } catch { /* keep in memory */ } }
  // 2) the icons on the hideout view itself: each built station shows its level (03) at its icon's lower right
  const top = Math.round(0.06 * H), area = { x: 0, y: top, width: W, height: y0 - top }, f3 = (3 * 1080) / H, nums = [];
  for (const treat of ['a', 'c']) {
    const r = await (await reader()).recognize(prep(img.crop(area), f3, treat), {}, { text: true, blocks: true });
    for (const w of wordsOf(r.data)) {
      const t = String((w && w.text) || '').trim().replace(/[@OØ]/g, '0');
      if (!/^0?[1-6]$/.test(t)) continue;
      const x0 = w.bbox.x0 / f3, yy = top + w.bbox.y0 / f3;
      if (!nums.some((n) => Math.abs(n.x0 - x0) < 8 * k && Math.abs(n.y0 - yy) < 8 * k)) nums.push({ x0, y0: yy, level: +t.slice(-1) });
    }
  }
  const names2 = Object.keys(lib);
  for (const n of nums) {
    const v = iconSig(g, n.x0 - 14 * k, n.y0 - 21 * k, k);
    const sc = names2.map((nm) => [iconCorr(v, lib[nm]), nm]).sort((a, b) => b[0] - a[0]);
    if (!sc.length || sc[0][0] < 0.45 || sc[0][0] - (sc[1] ? sc[1][0] : 0) < 0.15) continue;
    if (out.some((o) => o.name === sc[0][1])) continue; // the bar already gave it
    out.push({ name: sc[0][1], level: n.level, orange: false, locked: false, from: 'icon' });
  }
  return out.length ? { kind: 'hideout', stations: out } : null;
}

/* ---------- menu screenshots: a quest's page on a trader's Tasks tab (name and its state: completed, etc.) ---------- */
async function readQuestPage(img) {
  const { width: W, height: H } = img.getSize();
  if (!W || !H) return null;
  const lw = await lineReader();
  const y = Math.round(0.215 * H), h = Math.round(0.055 * H);
  const st = ((await lw.recognize(grayPng(img.crop({ x: Math.round(0.86 * W), y, width: Math.round(0.11 * W), height: h }), (4 * 1080) / H, 70), {}, { text: true })).data.text || '').toLowerCase();
  const state = /complet/.test(st) ? 'completed' : /fail/.test(st) ? 'failed' : /progress|started|active/.test(st) ? 'started' : '';
  if (!state) return null;
  const tt = ((await lw.recognize(grayPng(img.crop({ x: Math.round(0.3 * W), y, width: Math.round(0.5 * W), height: h }), (2 * 1080) / H), {}, { text: true })).data.text || '');
  const title = tt.replace(/\s+/g, ' ').replace(/^[^A-Za-z0-9]+/, '').replace(/\s+(Any location|Customs|Woods|Factory|Interchange|Shoreline|Reserve|Lighthouse|Streets of Tarkov|Ground Zero|The Lab|Labyrinth|Icebreaker)\b.*$/i, '').trim();
  return title.length >= 3 ? { title, state } : null;
}

/* ---------- Character > Tasks: the task table (name, location, status, progress) ---------- */
// how full a task row's progress bar is (0-100), from its pixels: filled part bright, empty part near black
function barFill(img, y) {
  const { width: W, height: H } = img.getSize(), x0 = Math.round(0.556 * W), w = Math.round(0.1 * W), y0 = Math.round(y + 0.008 * H), h = Math.max(1, Math.round(0.018 * H));
  const c = img.crop({ x: x0, y: y0, width: w, height: h }), z = c.getSize(), b = c.toBitmap();
  let best = null;
  for (let j = 0; j < z.height; j++) {
    const on = [];
    for (let i = 0; i < z.width; i++) { const k = (j * z.width + i) * 4, g = 0.114 * b[k] + 0.587 * b[k + 1] + 0.299 * b[k + 2]; if (g < 22 || g > 70) on.push([i, g > 70]); }
    if (on.length < 0.6 * z.width) continue;
    const span = on[on.length - 1][0] - on[0][0] + 1, fill = on.filter((p) => p[1]).length;
    if (!best || fill > best.fill) best = { span, fill };
  }
  return best && best.span ? (100 * best.fill) / best.span : null;
}
async function readTaskList(img) {
  const { width: W, height: H } = img.getSize();
  if (!W || !H) return null;
  const f = (2 * 1080) / H, rd = await reader();
  // the table header says Task, Location, Status, Progress
  const head = String(((await rd.recognize(prep(img.crop({ x: 0, y: Math.round(0.095 * H), width: Math.round(0.66 * W), height: Math.round(0.035 * H) }), f, 'a'), {}, { text: true })).data || {}).text || '').toUpperCase();
  if (!/TASK/.test(head) || !/PROGRESS/.test(head) || !/(STATUS|LOCATION)/.test(head)) return null;
  // task names, one per row, with where each row sits
  const top = Math.round(0.13 * H), col = { x: Math.round(0.138 * W), y: top, width: Math.round(0.26 * W), height: Math.round(0.845 * H) };
  const { data } = await rd.recognize(prep(img.crop(col), f, 'a'), {}, { text: true, blocks: true });
  const rows = [];
  for (const w of wordsOf(data || {})) {
    const t = String(w.text || '').trim(); if (!t) continue;
    const y = top + ((w.bbox.y0 + w.bbox.y1) / 2) / f, x = w.bbox.x0;
    let r = rows.find((q) => Math.abs(q.y - y) < 0.02 * H); if (!r) rows.push((r = { y, w: [] }));
    r.w.push([x, t]);
  }
  const lw = await lineReader(), cell = async (x0, x1, y0, y1) => ((await lw.recognize(grayPng(img.crop({ x: Math.round(x0 * W), y: Math.max(0, Math.round(y0)), width: Math.round((x1 - x0) * W), height: Math.round(y1 - y0) }), (3 * 1080) / H), {}, { text: true })).data.text || '').trim();
  const tasks = [];
  for (const r of rows.sort((a, b) => a.y - b.y)) {
    const title = r.w.sort((a, b) => a[0] - b[0]).map((x) => x[1]).join(' ').replace(/^[^A-Za-z0-9]+/, '').replace(/\s+/g, ' ').trim();
    if (title.length < 3 || r.y > 0.97 * H) continue;
    const st = (await cell(0.48, 0.552, r.y - 0.025 * H, r.y + 0.025 * H)).toLowerCase();
    const state = /complet|success/.test(st) ? 'completed' : /fail/.test(st) ? 'failed' : /activ|progress|start/.test(st) ? 'started' : '';
    // the percentage text (the game's 3 reads like a 5) checked against how full the row's progress bar is
    const pm = /(\d{1,3})\s*%/.exec(await cell(0.585, 0.63, r.y - 0.04 * H, r.y)), bar = barFill(img, r.y);
    let pct = pm ? Math.min(100, +pm[1]) : null, approx = false;
    if (bar != null && (pct == null || Math.abs(pct - bar) > 6)) { pct = Math.round(bar); approx = true; }
    tasks.push({ title, state, pct, approx });
  }
  return tasks.length ? { kind: 'tasks', tasks } : null;
}

/* ---------- is this a screenshot with the inventory open? (the character tabs along the top) ---------- */
async function readInventoryOpen(img) {
  const { width: W, height: H } = img.getSize();
  if (!W || !H) return null;
  const f = (2 * 1080) / H, strip = img.crop({ x: 0, y: 0, width: Math.round(W * 0.75), height: Math.round(0.05 * H) });
  const { data } = await (await reader()).recognize(prep(strip, f, 'a'), {}, { text: true });
  const t = String((data && data.text) || '').toUpperCase();
  const hits = ['OVERALL', 'GEAR', 'HEALTH', 'SKILLS', 'TASKS', 'CUSTOMIZATION', 'ACHIEVEMENTS'].filter((w) => t.includes(w)).length;
  if (hits >= 3) return { kind: 'inventory' };
  // container windows can cover the tab bar: an open container window (found by its border and close button) is enough
  return popWindows(img, (63 * H) / 1080).length ? { kind: 'inventory', windows: true } : null;
}

/* ---------- menu screenshots: the Traders screen (standing under each trader) ---------- */
let digitWorker = null;
async function digitReader() {
  if (digitWorker) return digitWorker;
  const { PSM } = require('tesseract.js');
  digitWorker = await makeWorker(false);
  await digitWorker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE, tessedit_char_whitelist: '0123456789.-' });
  return digitWorker;
}
const TRADER_NAMES = ['Prapor', 'Therapist', 'Fence', 'Skier', 'Peacekeeper', 'Mechanic', 'Ragman', 'Jaeger', 'Ref', 'Lightkeeper', 'BTR Driver'];
const nrm = (s) => String(s || '').toLowerCase().replace(/[^a-z]/g, '');
async function readTraders(img) {
  const { width: W, height: H } = img.getSize();
  if (!W || !H) return null;
  const top = img.crop({ x: 0, y: 0, width: W, height: Math.round(0.4 * H) });
  const f = (2.5 * 1080) / H;
  const { data } = await (await reader()).recognize(prep(top, f, 'a'), {}, { text: true, blocks: true });
  const seen = new Map();
  for (const w of wordsOf(data)) {
    const t = nrm(w.text);
    const name = TRADER_NAMES.find((n) => nrm(n) === t || (t.length >= 5 && nrm(n).startsWith(t.slice(0, 5)) && Math.abs(nrm(n).length - t.length) <= 2));
    if (name && !seen.has(name)) seen.set(name, { x0: w.bbox.x0 / f, y0: w.bbox.y0 / f, x1: w.bbox.x1 / f, y1: w.bbox.y1 / f });
  }
  if (seen.size < 4) return null;
  const k = H / 1080, dw = await digitReader(), out = [];
  const bmp = img.toBitmap(), gray = (x, y) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= W || y >= H) return 255; const i = (y * W + x) * 4; return 0.114 * bmp[i] + 0.587 * bmp[i + 1] + 0.299 * bmp[i + 2]; };
  // loyalty badge (top-left of the portrait): a crown is LL4; otherwise I, II or III upright bars
  const badge = (cx, y1) => {
    const xs = [], rows = [];
    for (let x = cx - 51 * k; x <= cx - 36 * k; x += k) xs.push(x);
    for (let y = y1 - 101 * k; y <= y1 - 86 * k; y += k) rows.push(xs.map((x) => gray(x, y) < 110));
    const used = rows.filter((r) => r.filter(Boolean).length >= 2); // stray edge pixels don't count
    if (used.length < 5) return null;
    const runs = (r) => { const out = []; let n = 0; r.forEach((d) => { if (d) n++; else if (n) { out.push(n); n = 0; } }); if (n) out.push(n); return out; };
    const top = Math.max(...runs(used[0])), bot = Math.max(...runs(used[used.length - 1]));
    if (bot >= 7 && top <= 3) return 4;
    const mid = runs(used[Math.floor(used.length / 2)]).length;
    return mid >= 1 && mid <= 3 ? mid : null;
  };
  const ys = [...seen.values()].map((b) => b.y1).sort((a, b) => a - b), rowY = ys[Math.floor(ys.length / 2)]; // all names sit on one row
  for (const [name, b0] of seen) {
    const b = { ...b0, y1: Math.abs(b0.y1 - rowY) < 8 * k ? rowY : b0.y1 }, cx = (b.x0 + b.x1) / 2;
    // the standing sits just under the name; stop before the restock timer below it
    const box = { x: Math.max(0, Math.round(cx - 16 * k)), y: Math.round(b.y1 + 10 * k), width: Math.round(78 * k), height: Math.round(21 * k) };
    if (box.y + box.height > H || box.x + box.width > W) continue;
    const crop = img.crop(box), reads = [];
    for (const [ff, treat] of [[4, 'a'], [4, 'b'], [5, 'a'], [6, 'a']]) {
      const t = ((await dw.recognize(prep(crop, ff * 1080 / H, treat), {}, { text: true })).data.text || '').replace(/[^0-9.-]/g, '');
      if (t) reads.push(t);
    }
    if (reads.length) out.push({ name, reads, ll: badge(cx, b.y1) });
  }
  return out.length ? { kind: 'traders', traders: out } : null;
}

/* ---------- Stash tab: read every item label on a whole screenshot ---------- */
// Container windows opened over the gear screen have a 1px gold frame: long gold lines at the top and bottom.
// Item windows opened on top of the stash (a container, a wallet, a case): a 1px grey or gold frame
// next to black, a matching top and bottom edge, and the red close button in the title bar's right end.
function popWindows(img, cell) {
  const { width: W, height: H } = img.getSize(), b = img.toBitmap(), runs = [], out = [];
  const at = (x, y) => (y * W + x) * 4;
  const line = (i) => { const B = b[i], G = b[i + 1], R = b[i + 2]; return (R > 150 && G > 125 && B > 50 && B < 140 && R - B > 70) || (R >= 75 && R <= 105 && G >= 80 && G <= 108 && B >= 84 && B <= 112 && Math.abs(B - R) < 14); };
  const blk = (x, y) => { if (y < 0 || y >= H) return true; const i = at(x, y); return b[i] + b[i + 1] + b[i + 2] < 30; };
  const edge = (x, y) => line(at(x, y)) && (blk(x, y - 1) || blk(x, y + 1));
  for (let y = 1; y < H - 1; y++) for (let x = 0; x < W; x++) {
    if (!edge(x, y)) continue;
    const s0 = x; while (x < W && edge(x, y)) x++;
    if (x - s0 >= 3 * cell) runs.push([y, s0, x]);
  }
  for (const [y, a, c] of runs) {
    if (out.some((r) => Math.abs(r.y - y) < 4 && Math.abs(r.x - a) < 6)) continue;
    // the bottom line can be broken at one end by an item's text drawn over it: one matching end is enough there
    const bot = runs.filter(([y2, a2, c2]) => y2 - y >= 2 * cell && ((Math.abs(a2 - a) <= 6 && Math.abs(c2 - c) <= 6) || (Math.abs(c2 - c) <= 6 && a2 > a && a2 - a <= 2.5 * cell) || (Math.abs(a2 - a) <= 6 && c2 < c && c - c2 <= 2.5 * cell)));
    if (!bot.length) continue;
    let red = 0;
    for (let xx = Math.max(0, c - 30); xx < c - 2; xx++) for (let yy = y + 2; yy < Math.min(H, y + 0.45 * cell); yy++) { const i = at(xx, Math.round(yy)), B = b[i], G = b[i + 1], R = b[i + 2]; if (R > 40 && R > 2.5 * G && R > 2.5 * B) red++; }
    if (red < 6) continue;
    const yb = Math.max(...bot.filter((r) => r[0] - bot[0][0] <= 12).map((r) => r[0]));
    out.push({ x: a, y, width: c - a, height: yb - y, kind: 'window' });
  }
  // a window pushed against the top of the screen has no top border to find: from a bottom border, look straight up
  // for the window's red close button (top right of its title bar) and start the window just above it
  const redRow = (y, x0, x1) => { let n = 0; for (let x = Math.max(0, x0); x < Math.min(W, x1); x++) { const i = at(x, y), B = b[i], G = b[i + 1], R = b[i + 2]; if (R > 40 && R > 2.5 * G && R > 2.5 * B) n++; } return n; };
  for (const [y, a, c] of runs) {
    if (c - a < 5 * cell || y < 3 * cell) continue;
    if (out.some((o) => Math.abs(o.x - a) <= 8 && Math.abs(o.x + o.width - c) <= 8 && Math.abs(o.y + o.height - y) <= 14)) continue; // already a window's bottom
    if (runs.some(([y2, a2, c2]) => y2 > y && y2 - y <= 12 && Math.abs(a2 - a) <= 6 && Math.abs(c2 - c) <= 6)) continue; // only the lowest of a double line
    let top = -1;
    for (let yy = 0; yy < Math.min(y - 2 * cell, 0.12 * H); yy++) if (redRow(yy, Math.round(c - 0.6 * cell), c - 2) >= 4) { top = yy; break; }
    if (top < 0) continue;
    const y0 = Math.max(0, top - Math.round(4 * cell / 63));
    if (out.some((o) => o.x < c && o.x + o.width > a && o.y < y && o.y + o.height > y0)) continue;
    out.push({ x: a, y: y0, width: c - a, height: y - y0, kind: 'window' });
  }
  // a window's top must include its title bar: if the close button sits above the line taken as the top, that line
  // was the bottom of the title bar, so move the top up to just above the button
  for (const o of out) {
    const x1 = o.x + o.width; let top = -1;
    for (let yy = o.y - 1; yy >= Math.max(0, o.y - Math.round(0.7 * cell)); yy--) { if (redRow(yy, Math.round(x1 - 0.6 * cell), x1 - 2) >= 4) top = yy; else if (top >= 0) break; }
    if (top >= 0) { const y0 = Math.max(0, top - Math.round(4 * cell / 63)); o.height += o.y - y0; o.y = y0; }
  }
  return out.filter((o) => !out.some((p) => p !== o && p.x <= o.x + 2 && p.y <= o.y + 2 && p.x + p.width >= o.x + o.width - 2 && p.y + p.height >= o.y + o.height - 2));
}

/* where a window's grid rows sit: the horizontal grid lines repeat every cell, so the row offset with the most
   edge contrast along it is the one */
function gridPhase(img, w, cell) {
  const { width: W, height: H } = img.getSize(), b = img.toBitmap(), P = Math.round(cell), sc = new Array(P).fill(0);
  const g = (x, y) => { const i = (y * W + x) * 4; return 0.114 * b[i] + 0.587 * b[i + 1] + 0.299 * b[i + 2]; };
  const x0 = Math.round(w.x + 10), x1 = Math.round(Math.min(W - 1, w.x + w.width - 10)), y0 = Math.round(w.y + 22 * cell / 63), y1 = Math.round(Math.min(H - 1, w.y + w.height - 10));
  if (y1 - y0 < 2 * P || x1 - x0 < 2 * P) return null;
  for (let y = y0; y < y1; y++) { let s = 0; for (let x = x0; x < x1; x += 2) s += Math.abs(g(x, y) - g(x, y - 1)); sc[y % P] += s; }
  return sc.indexOf(Math.max(...sc));
}

/* One read for many label strips: each strip (the top of one grid cell) is enlarged 3x, turned to dark text on white
   with its own contrast stretch, and stacked under the others with a blank gap. Words map back to their cell. */
async function readSheet(img, list, cell, k, P) {
  const f = 3, sw = Math.round((cell - 1 * k) * f), sh = Math.round(14 * k * f), gap = Math.round(12 * f), W = sw + 2 * gap, H = gap + list.length * (sh + gap);
  const out = Buffer.alloc(W * H * 4, 255);
  list.forEach((c, n) => {
    const crop = img.crop({ x: Math.round(c.x + 2 * k), y: Math.round(c.y + 2 * k), width: Math.round(cell - 1 * k), height: Math.round(14 * k) }).resize({ width: sw, height: sh, quality: 'best' });
    const bm = crop.toBitmap(), g = new Float32Array(sw * sh);
    for (let i = 0; i < g.length; i++) g[i] = 0.114 * bm[i * 4] + 0.587 * bm[i * 4 + 1] + 0.299 * bm[i * 4 + 2];
    const srt = Float32Array.from(g).sort(), lo = srt[Math.floor(g.length * 0.05)], hi = srt[Math.min(g.length - 1, Math.floor(g.length * 0.995))], span = Math.max(1, hi - lo);
    const top = gap + n * (sh + gap);
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
      const v = 255 - Math.max(0, Math.min(255, ((g[y * sw + x] - lo) / span) * 255)), o = ((top + y) * W + gap + x) * 4;
      out[o] = out[o + 1] = out[o + 2] = v;
    }
  });
  const { data } = await P.pick().recognize(nativeImage.createFromBitmap(out, { width: W, height: H }).toPNG(), {}, { text: true, blocks: true });
  return wordsOf(data).filter((x) => x && x.text && String(x.text).trim() && (x.confidence == null || x.confidence > 20)).map((x) => {
    const n = Math.floor(((x.bbox.y0 + x.bbox.y1) / 2 - gap / 2) / (sh + gap)), c = list[n];
    if (!c) return null;
    return { text: String(x.text).trim(), x0: c.x + 2 * k + (x.bbox.x0 - gap) / f, x1: c.x + 2 * k + (x.bbox.x1 - gap) / f, y0: c.y + 2 * k, y1: c.y + 14 * k, cell: true };
  }).filter(Boolean);
}

// 1) a coarse read in overlapping strips finds some labels; 2) labels that are real short names show where
// each item grid's rows are; 3) each row's thin label band is read on its own (much more reliable).
async function readStashShot(img, shorts) {
  scansRunning++;
  try { return await readStashShotNow(img, shorts); } finally { scansRunning--; if (shrinkLater || lowUse) shrinkPool(); }
}
async function readStashShotNow(img, shorts) {
  const { width: W, height: H } = img.getSize();
  if (!W || !H) throw new Error('that picture could not be opened');
  const t0 = Date.now(), T = {}, mark = (n) => { T[n] = Date.now() - t0; };
  const k = H / 1080, cell = 63 * k, P = await readerPool(), known = new Set(shorts || []);
  mark('readers'); T.n = P.all.length;
  const read = async (box, f, treat) => {
    const { data } = await P.pick().recognize(prep(img.crop(box), f, treat), {}, { text: true, blocks: true });
    return wordsOf(data).filter((x) => x && x.text && String(x.text).trim() && (x.confidence == null || x.confidence > 30))
      .map((x) => ({ text: String(x.text).trim(), x0: box.x + x.bbox.x0 / f, y0: box.y + x.bbox.y0 / f, x1: box.x + x.bbox.x1 / f, y1: box.y + x.bbox.y1 / f }));
  };
  // Pop-up windows open on top of the stash: read only those. Otherwise read the whole screen
  // except the game's own menus, tabs and bars, the equipment slots, pouch, special slots and quick-use bar.
  const wins = popWindows(img, cell);
  const titles = Promise.all(wins.map(async (w) => {
    // the title bar: item name on the left, your tag on the right, then the window's own buttons (read without the
    // usual confidence cut: a short tag like "TB1" often comes back with low confidence)
    const box = { x: w.x, y: w.y + 1, width: w.width, height: Math.round(23 * k) };
    const readTitle = async (bx, f, treat) => {
      try { const { data } = await P.pick().recognize(prep(img.crop(bx), f, treat)); return wordsOf(data).filter((x) => x && x.text && String(x.text).trim()).map((x) => ({ text: String(x.text).trim(), x0: bx.x + x.bbox.x0 / f, x1: bx.x + x.bbox.x1 / f })); } catch { return []; }
    };
    // the tag as the reader may see it: T/I/l for T, B/8 for B, I/l/| for 1, O for 0
    const tagOf = (list) => {
      const keep = list.filter((x) => x.x1 < w.x + w.width - 0.5 * cell && /[a-z0-9]/i.test(x.text) && !/^(TL|TI|T1|X+|\*X)$/i.test(x.text)).sort((a, b) => a.x0 - b.x0);
      const txt = keep.filter((x) => x.x0 > w.x + w.width / 3).map((x) => x.text).join(' ').replace(/\s+/g, ' ').trim();
      const m = /(?:^|[^A-Za-z0-9])[TIl7]\s?[B8]\s?([0-9IlOo|]{1,2})(?![A-Za-z0-9])\W*(.*)$/.exec(' ' + txt);
      return { keep, m };
    };
    let ws = await readTitle(box, 3 / k, 'a'), { keep, m } = tagOf(ws);
    if (!m) { // a second, closer look at the right half, where the tag sits
      const bx = { x: Math.round(w.x + w.width / 2), y: box.y, width: Math.round(w.width / 2), height: box.height };
      const r2 = tagOf(await readTitle(bx, 4 / k, 'b'));
      if (r2.m) m = r2.m;
    }
    const left = keep.filter((x) => x.x0 < w.x + w.width / 2 && x.text.replace(/[^a-z0-9]/gi, '').length > 1);
    w.title = left.filter((x) => /[a-z]{3}/i.test(x.text)).map((x) => x.text).join(' ').trim();
    if (m) { w.tag = 'TB' + m[1].replace(/[Il|]/g, '1').replace(/[Oo]/g, '0'); w.tagName = m[2].replace(/^[^A-Za-z0-9]+/, '').trim(); }
  }));
  // items are read from below each window's title bar (its name and tag aren't items)
  const hdr = Math.round(25 * k);
  // a window's grid sits at a fixed place: item right edges 5px past whole cells from its left edge, item tops 26px below its top
  const regions = wins.length ? wins.map((w) => {
    // the grid usually starts right under the title bar; some windows add a search bar first. The grid lines show
    // where the rows really are: if they disagree with the usual place by more than a few pixels, follow them
    let gy = w.y + 26 * k, top = w.y + hdr;
    const ph = gridPhase(img, w, cell);
    if (ph != null) { const d = (((ph - gy) % cell) + cell) % cell; if (d > 6 * k && d < cell - 6 * k) { gy += d; top = Math.round(gy - 1 * k); } }
    return { ...w, y: top, height: w.y + w.height - top, gx: w.x + 5 * k, gy };
  }) : [{ x: 0, y: Math.round(0.07 * H), width: W, height: Math.round(0.89 * H), kind: 'screen' }];
  const strips = [];
  for (const R of regions) for (let y = R.y; y < R.y + R.height; y += 3 * cell) {
    const h = Math.round(Math.min(4 * cell, R.y + R.height - y)); if (h < 8) break;
    strips.push({ x: R.x, y: Math.round(y), width: R.width, height: h });
  }
  let coarse = (await Promise.all(strips.map((b) => read(b, 2.5 / k, 'a')))).flat();
  mark('coarse');
  const skip = wins.length ? [] : StashMatch.chromeSkips(coarse, cell);
  const skipped = (x) => { const cx = (x.x0 + x.x1) / 2, cy = (x.y0 + x.y1) / 2; return skip.some((r) => cx >= r.x && cx <= r.x + r.width && cy >= r.y && cy <= r.y + r.height); };
  coarse = coarse.filter((x) => !skipped(x));
  const inR = (x, y) => regions.findIndex((R) => x >= R.x && x <= R.x + R.width && y >= R.y && y <= R.y + R.height);
  const groups = [];
  for (const x of coarse) {
    const t = x.text.toLowerCase().replace(/[^a-z0-9]+/g, '');
    if (t.length < 3 || !known.has(t)) continue;
    const top = x.y0 - 4 * k, ph = ((top % cell) + cell) % cell;
    const ri = inR(x.x1 - 2, x.y0 + 2);
    let g = groups.find((G) => G.ri === ri && Math.min(Math.abs(G.ph - ph), cell - Math.abs(G.ph - ph)) < 5 * k);
    if (!g) groups.push((g = { ph, ri, xs: [], ys: [] }));
    g.xs.push(x.x1); g.ys.push(top);
  }
  const bands = [];
  for (const g of groups) {
    if (g.xs.length < 2) continue;
    const R = regions[g.ri] || { x: 0, y: 0, width: W, height: H };
    const x0 = Math.max(R.x, Math.min(...g.xs) - 4 * cell), x1 = Math.min(R.x + R.width, Math.max(...g.xs) + cell);
    for (let t = Math.min(...g.ys) - 2 * cell; t <= Math.max(...g.ys) + 3 * cell; t += cell) {
      if (t < R.y || t + 17 * k >= Math.min(H, R.y + R.height)) continue;
      bands.push({ x: Math.round(x0), y: Math.round(t + k), width: Math.round(x1 - x0), height: Math.round(16 * k) });
    }
  }
  // 4) every grid cell's label strip on its own: cut out, contrast-stretched, and stacked into a few tall sheets, so an
  // item's picture can't spill into its label the way it can in a whole-row read (this finds most of what rows miss)
  const cells = [], addCell = (x, y) => { if (!cells.some((c) => Math.abs(c.x - x) < 4 && Math.abs(c.y - y) < 4)) cells.push({ x: Math.round(x), y: Math.round(y) }); };
  // inside a container window: every cell of its grid that has anything in its label strip
  const bm = img.toBitmap(), inked = (x, y) => {
    let n = 0, s1 = 0, s2 = 0;
    for (let yy = Math.round(y + 3 * k); yy < y + 13 * k; yy += 2) for (let xx = Math.round(x + 4 * k); xx < x + cell - 3 * k; xx += 2) {
      const i = (yy * W + xx) * 4; if (i < 0 || i >= bm.length) continue; const g = 0.114 * bm[i] + 0.587 * bm[i + 1] + 0.299 * bm[i + 2]; n++; s1 += g; s2 += g * g; }
    const m = s1 / (n || 1); return Math.sqrt(Math.max(0, s2 / (n || 1) - m * m)) > 18;
  };
  for (const R of regions) {
    if (R.gx == null) continue;
    for (let t = R.gy + Math.ceil((R.y - R.gy) / cell) * cell; t + 17 * k < R.y + R.height; t += cell)
      for (let xr = R.gx + Math.floor((R.x + R.width - R.gx) / cell) * cell; xr - cell >= R.x - 2; xr -= cell) if (inked(xr - cell, t)) addCell(xr - cell, t);
  }
  for (const g of groups) {
    if (regions[g.ri] && regions[g.ri].gx != null) continue; // window grids are done above
    if (g.xs.length < 2) continue;
    const R = regions[g.ri] || { x: 0, y: 0, width: W, height: H };
    const sorted = g.xs.map((x) => (((x + 2 * k) % cell) + cell) % cell).sort((a, b) => a - b), px = sorted[Math.floor(sorted.length / 2)]; // text ends ~2px before the cell's edge
    const x0 = Math.max(R.x, Math.min(...g.xs) - 4 * cell), x1 = Math.min(R.x + R.width, Math.max(...g.xs) + cell);
    for (let t = Math.min(...g.ys) - 2 * cell; t <= Math.max(...g.ys) + 3 * cell; t += cell) {
      if (t < R.y || t + 17 * k >= Math.min(H, R.y + R.height)) continue;
      for (let xr = px + Math.floor((x1 - px) / cell) * cell; xr - cell >= x0 - 2; xr -= cell)
        addCell(xr - cell, t);
    }
  }
  const sheets = [];
  for (let i = 0; i < cells.length; i += 50) sheets.push(cells.slice(i, i + 50));
  const [cellWords, bandsA, bandsB] = await Promise.all([
    Promise.all(sheets.map((list) => readSheet(img, list, cell, k, P))).then((x) => x.flat().filter((w) => !skipped(w))),
    ...['a', 'b'].map(async (tr) => (await Promise.all(bands.map((b) => read(b, 3 / k, tr)))).flat())]);
  await titles; wins.forEach((w, i) => { if (regions[i]) Object.assign(regions[i], { title: w.title, tag: w.tag, tagName: w.tagName }); }); mark('labels'); T.strips = strips.length; T.bands = bands.length * 2; T.sheets = sheets.length;
  return { W, H, cell, regions, skip, timing: T, passes: [coarse, bandsA.filter((x) => !skipped(x)), bandsB.filter((x) => !skipped(x)), cellWords], image: 'data:image/jpeg;base64,' + img.toJPEG(85).toString('base64') };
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
  if (cardOff) return;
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

/* ---------- stash overlay: Alt+Shift+O reads the screen once and draws a coloured box over each item in a see-through,
   click-through window. The boxes stay until you press O (or Alt+Shift+O again). The board page matches and prices
   the items. The overlay window is left out of screen captures, so it never reads its own boxes. ---------- */
const LIVE_KEY = 'Alt+Shift+O', HIDE_KEY = 'O';
let overlay = null, liveOn = false, liveBusy = false, liveSeq = 0, liveShorts = [], hideTimer = null;
async function grab(d) {
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor) } });
  const src = sources.find((s) => String(s.display_id) === String(d.id)) || sources[0];
  if (!src) throw new Error('the screen could not be captured');
  return src.thumbnail;
}
function ensureOverlay(d) {
  if (!overlay || overlay.isDestroyed()) {
    overlay = new BrowserWindow({ ...d.bounds, frame: false, transparent: true, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
      alwaysOnTop: true, skipTaskbar: true, focusable: false, show: false, hasShadow: false,
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
    overlay.setIgnoreMouseEvents(true);
    overlay.setContentProtection(true); // keeps the boxes out of our own screen reads
    overlay.loadURL('app://board/overlay.html');
  }
  const b = overlay.getBounds();
  if (b.x !== d.bounds.x || b.y !== d.bounds.y || b.width !== d.bounds.width || b.height !== d.bounds.height) overlay.setBounds(d.bounds);
  overlay.setAlwaysOnTop(true, 'screen-saver');
  return overlay;
}
function toOverlay(data) {
  if (!overlay || overlay.isDestroyed()) return;
  const send = () => overlay.webContents.send('overlay:data', data);
  if (overlay.webContents.isLoading()) overlay.webContents.once('did-finish-load', send); else send();
}
// O hides the boxes: it is only taken from the game while they are showing
function holdHideKey(on) {
  try { if (on) { if (!globalShortcut.isRegistered(HIDE_KEY)) globalShortcut.register(HIDE_KEY, () => setLive(false)); } else if (globalShortcut.isRegistered(HIDE_KEY)) globalShortcut.unregister(HIDE_KEY); } catch { /* taken */ }
}
async function readOnce() {
  const board = getBoard();
  if (!board || liveBusy) return;
  liveBusy = true;
  const seq = ++liveSeq;
  try {
    const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    ensureOverlay(d);
    toOverlay({ state: 'reading', boxes: [] });
    overlay.showInactive(); holdHideKey(true);
    const img = await grab(d);
    if (seq !== liveSeq) return;
    // only read when the inventory or stash is open (one small read of the tab bar)
    if (!(await readInventoryOpen(img).catch(() => null))) {
      toOverlay({ state: 'closed', boxes: [] });
      clearTimeout(hideTimer); hideTimer = setTimeout(() => { if (seq === liveSeq) setLive(false); }, 2500);
      return;
    }
    const r = await readStashShot(img, liveShorts);
    if (seq !== liveSeq) return;
    r.seq = seq; r.sc = img.getSize().width / d.bounds.width; r.live = true;
    board.webContents.send('stash:live', r);
  } catch (e) {
    toOverlay({ state: 'error', note: String(e && e.message || e).slice(0, 120) });
  } finally { liveBusy = false; }
}
function setLive(on) {
  liveOn = !!on; clearTimeout(hideTimer);
  if (liveOn) readOnce();
  else { liveSeq++; holdHideKey(false); if (overlay && !overlay.isDestroyed()) { toOverlay({ state: 'off', boxes: [] }); overlay.hide(); } }
  const board = getBoard(); if (board) board.webContents.send('stash:liveState', liveOn);
  return liveOn;
}

/* the game's weapon groups (BSG category ids), for the Guns tab */
const GUN_KINDS = { '617f1ef5e8b54b0998387733': 'Revolvers', '5447b5f14bdc2d61278b4567': 'Assault rifles', '5447b5fc4bdc2d87278b4567': 'Assault carbines', '5447b5e04bdc2d62278b4567': 'SMGs',
  '5447bed64bdc2d97278b4568': 'Machine guns', '5447b6194bdc2d67278b4567': 'Marksman rifles', '5447b6254bdc2dc3278b4568': 'Bolt-action rifles',
  '5447b6094bdc2dc3278b4567': 'Shotguns', '5447b5cf4bdc2d65278b4567': 'Pistols' };
/* ---------- Tarkov.dev data, cached for an hour ---------- */
const mem = {};
const prettify = (s) => String(s || '').replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
async function stashData(mode, fresh) {
  mode = mode === 'pve' ? 'pve' : 'regular';
  const file = path.join(app.getPath('userData'), `stash-${mode}.json`);
  const fresh2 = fresh && !(mem[mode] && Date.now() - mem[mode].at < 120e3); // the Prices page's refresh button, at most every 2 minutes
  if (!fresh2 && mem[mode] && Date.now() - mem[mode].at < 3600e3) return mem[mode];
  let cached = null;
  if (!fresh2) try { cached = JSON.parse(await fs.promises.readFile(file, 'utf8')); if (cached.v === 13 && Date.now() - cached.at < 3600e3) return (mem[mode] = cached); } catch { /* none */ }
  const get = async (f) => { const r = await net.fetch(`https://json.tarkov.dev/${mode}/${f}`); if (!r.ok) throw new Error(`Tarkov.dev answered ${r.status} for ${f}`); const j = await r.json(); return j.data || j; };
  try {
    const [items, itemsEn, tradersEn, hideout, hideoutEn, tasks, tasksEn, traders, maps, barters, crafts] = await Promise.all(['items', 'items_en', 'traders_en', 'hideout', 'hideout_en', 'tasks', 'tasks_en', 'traders', 'maps', 'barters', 'crafts'].map((f) => get(f).catch((e) => (f.endsWith('_en') || f === 'traders' || f === 'maps' || f === 'barters' || f === 'crafts' ? {} : Promise.reject(e)))));
    const T = (k) => itemsEn[k], TR = (id) => tradersEn[id + ' Nickname'] || '';
    const out = { v: 13, hb: {}, guns: [], taskGear: {}, taskReq: {}, taskFail: {}, objZones: {}, mapIds: {}, ammo: [], at: Date.now(), mode, flea: { min: 15, ro: 0.05, rr: 0.05 }, items: [], hideout: [], taskItems: [], traders: [] };
    const img = {};
    for (const t of Object.values((traders && (traders.traders || traders)) || {})) {
      if (!t || !t.id) continue;
      if (t.imageLink && /^https:\/\/assets\.tarkov\.dev\//.test(t.imageLink)) img[t.id] = t.imageLink;
      const name = TR(t.id) || prettify(t.normalizedName);
      if (Array.isArray(t.levels) && t.levels.length) out.traders.push({ id: t.id, name, img: img[t.id] || '', levels: t.levels.map((L) => ({ l: +L.level, lvl: +L.requiredPlayerLevel || 0, rep: +L.requiredReputation || 0 })) });
    }
    for (const c of Object.values(items.handbookCategories || {})) if (c && c.id) out.hb[c.id] = { n: T(c.id) || T(c.id + ' Name') || prettify(c.normalizedName || ''), p: c.parent || '' };
    const fm = items.fleaMarket; if (fm) out.flea = { min: +fm.minPlayerLevel || 15, ro: +fm.sellOfferFeeRate || 0.05, rr: +fm.sellRequirementFeeRate || 0.05 };
    for (const it of Object.values(items.items || {})) {
      const types = it.types || [];
      if (types.includes('preset')) continue;
      const n = T(it.id + ' Name') || '', s = T(it.id + ' ShortName') || '';
      if (!n && !s) continue;
      const sell = (it.sellToTrader || []).filter((x) => x && x.trader && +x.priceRUB > 0).map((x) => [TR(x.trader) || 'Trader', Math.round(+x.priceRUB), img[x.trader] || '']).sort((a, b) => b[1] - a[1]);
      // where traders sell it (cheapest offer per trader): [trader, loyalty level, roubles, needs a quest]
      const buy = []; for (const o of it.buyFromTrader || []) { if (!o || !o.trader || !(+o.priceRUB > 0)) continue; const tn = TR(o.trader) || 'Trader', had = buy.find((b) => b[0] === tn);
        if (!had) buy.push([tn, +o.minTraderLevel || 1, Math.round(+o.priceRUB), !!o.taskUnlock]); else if (+o.priceRUB < had[2]) { had[1] = +o.minTraderLevel || 1; had[2] = Math.round(+o.priceRUB); had[3] = !!o.taskUnlock; } }
      const slotsOf = (pp) => (pp && Array.isArray(pp.slots) ? pp.slots : []).map((x) => [String(x.nameId || x.name || ''), x.required ? 1 : 0, ((x.filters && x.filters.allowedItems) || x.allowedItems || []).map(idOf).filter(Boolean)]).filter((x) => x[2].length);
      const prm = it.properties, mod = prm && /^ItemProperties(WeaponMod|Scope|Magazine|Barrel)$/.test(prm.propertiesType || '') ? { e: +prm.ergonomics || 0, r: +prm.recoilModifier || 0, a: +prm.accuracyModifier || 0 } : prm && prm.propertiesType === 'ItemPropertiesAmmo' && +prm.recoilModifier ? { e: 0, r: +prm.recoilModifier, a: 0, ammo: true } : null;
      out.items.push({ id: it.id, n, s, w: +it.width || 1, h: +it.height || 1, base: +it.basePrice || 0, low: +it.lastLowPrice || 0, avg: +it.avg24hPrice || 0, noFlea: types.includes('noFlea'), offers: +it.lastOfferCount || 0, ...(+it.minLevelForFlea ? { fleaLvl: +it.minLevelForFlea } : {}), minFlea: +it.minLevelForFlea || 0, sell, ...(buy.length ? { buy } : {}), ...(mod ? { mod } : {}), ...((mod && !mod.ammo) || types.includes('gun') ? (() => { const sl = slotsOf(prm), cf = (it.conflictingItems || []).map(idOf).filter(Boolean); return { ...(sl.length ? { sl } : {}), ...(cf.length ? { cf } : {}) }; })() : {}), ...((it.handbookCategories || [])[0] ? { hb: it.handbookCategories[0] } : {}) });
      const pr = it.properties;
      if (pr && pr.caliber && (types.includes('gun') || types.includes('weapon'))) out.items[out.items.length - 1].cal = String(pr.caliber);
      // guns, for the Guns tab: their stock (default build) handling and what they fire
      if (pr && pr.propertiesType === 'ItemPropertiesWeapon' && pr.caliber) {
        const cats = it.categories || [], kind = Object.entries(GUN_KINDS).find(([cid]) => cats.includes(cid) || it.bsgCategoryId === cid);
        if (kind) out.guns.push({ id: it.id, n, s, kind: kind[1], cal: String(pr.caliber), rate: +pr.fireRate || 0, ergo: +(pr.defaultErgonomics ?? pr.ergonomics) || 0,
          rv: +(pr.defaultRecoilVertical ?? pr.recoilVertical) || 0, rh: +(pr.defaultRecoilHorizontal ?? pr.recoilHorizontal) || 0, modes: (pr.fireModes || []).map(String),
          be: +pr.ergonomics || 0, brv: +pr.recoilVertical || 0, brh: +pr.recoilHorizontal || 0,
          dist: +pr.effectiveDistance || 0, price: types.includes('noFlea') ? 0 : Math.round(+it.lastLowPrice || +it.avg24hPrice || 0), noFlea: types.includes('noFlea'), offers: +it.lastOfferCount || 0, ...(+it.minLevelForFlea ? { fleaLvl: +it.minLevelForFlea } : {}) });
      }
      if (types.includes('ammo') && pr && pr.caliber && +pr.damage > 0 && pr.ammoType !== 'grenade') out.ammo.push({ id: it.id, n, s, cal: String(pr.caliber), dmg: +pr.damage, pen: +pr.penetrationPower || 0, ad: +pr.armorDamage || 0, pc: +pr.projectileCount || 1, frag: +pr.fragmentationChance || 0, speed: +pr.initialSpeed || 0, tracer: !!pr.tracer, price: types.includes('noFlea') ? 0 : Math.round(+it.lastLowPrice || +it.avg24hPrice || 0), noFlea: types.includes('noFlea'), offers: +it.lastOfferCount || 0, ...(+it.minLevelForFlea ? { fleaLvl: +it.minLevelForFlea } : {}) });
    }
    for (const st of Object.values(hideout || {})) {
      if (!st || !Array.isArray(st.levels)) continue;
      const idOf = (x) => (x && x.id ? x.id : x);
      out.hideout.push({ id: st.id, name: hideoutEn[st.name] || prettify(st.normalizedName), img: /^https:\/\/assets\.tarkov\.dev\//.test(st.imageLink || '') ? st.imageLink : '',
        levels: st.levels.map((L) => ({ l: +L.level, time: +L.constructionTime || 0,
          req: (L.itemRequirements || []).map((r) => [idOf(r.item), +r.count || 1, !!(r.attributes && (r.attributes.foundInRaid === true || r.attributes.foundInRaid === 'true'))]),
          st: (L.stationLevelRequirements || []).map((r) => [idOf(r.station), +r.level || 1]),
          tr: (L.traderRequirements || []).map((r) => [TR(idOf(r.trader)) || '', +r.value || 0, r.requirementType || 'loyaltyLevel']),
          sk: (L.skillRequirements || []).map((r) => [String(r.skill || r.name || '').replace(/([a-z])([A-Z])/g, '$1 $2'), +r.level || 1]) })) });
    }
    out.hideout.sort((a, b) => a.name.localeCompare(b.name));
    // ammo you can craft in the hideout or barter for from a trader: where, at what level, how many, and what it takes
    {
      const ammo = new Map(out.ammo.map((a) => [a.id, a])), idOf = (x) => (x && x.id ? x.id : x), list = (v) => (Array.isArray(v) ? v : Object.values(v || {}));
      const stName = (id) => (out.hideout.find((h) => h.id === id) || {}).name || 'Hideout';
      const reqs = (r) => list(r).map((q) => [idOf(q.item), +q.count || 1]).filter((q) => q[0]);
      // the quest that unlocks a craft or barter: its id (so the board can tell if you've done it) and its name
      const allTasks = list(tasks && tasks.tasks ? tasks.tasks : tasks), lock = (x) => { const id = idOf(x.taskUnlock); if (!id) return {}; const t = allTasks.find((q) => q && q.id === id) || {}; return { task: true, tid: id, tn: tasksEn[id + ' name'] || tasksEn[t.name] || t.name || '' }; };
      for (const c of list(crafts)) {
        for (const rw of list(c.rewardItems && c.rewardItems.length ? c.rewardItems : [c.productItem]).filter(Boolean)) {
          const a = ammo.get(idOf(rw.item)); if (!a) continue;
          (a.crafts ||= []).push({ st: stName(idOf(c.station)), lvl: +c.level || 1, n: +rw.count || 1, t: +c.duration || 0, req: reqs(c.requiredItems), ...lock(c) });
        }
      }
      for (const b of list(barters)) {
        for (const rw of list(b.rewardItems && b.rewardItems.length ? b.rewardItems : [b.offeredItem]).filter(Boolean)) {
          const a = ammo.get(idOf(rw.item)); if (!a) continue;
          (a.barters ||= []).push({ tr: TR(idOf(b.trader)) || 'Trader', ll: +b.minTraderLevel || +b.level || 1, n: +rw.count || 1, req: reqs(b.requiredItems), ...lock(b) });
        }
      }
    }
    for (const t of Object.values(tasks.tasks || tasks || {})) {
      if (!t || !Array.isArray(t.objectives)) continue;
      const tn = tasksEn[t.id + ' name'] || tasksEn[t.name] || t.name || '';
      for (const o of t.objectives) if ((o.type === 'giveItem' || o.type === 'plantItem') && Array.isArray(o.items) && o.items.length && !o.optional)
        out.taskItems.push({ t: t.id, tn, o: o.id, ty: o.type, n: +o.count || 1, fir: !!o.foundInRaid, items: o.items.map((x) => (x && x.id) || x) });
      // trader loyalty level / standing a quest needs to unlock
      const trq = (t.traderRequirements || t.traderLevelRequirements || []).map((r) => r && ({ tr: (r.trader && (r.trader.id || r.trader)) || '', ty: r.requirementType || (r.level != null ? 'level' : 'level'), cmp: r.compareMethod || '>=', v: r.value != null ? +r.value : +r.level })).filter((r) => r && r.tr && isFinite(r.v));
      if (trq.length) out.taskReq[t.id] = trq;
      // quests that fail this one when finished (choosing an ending)
      const fails = (t.failConditions || []).filter((f) => f && f.type === 'taskStatus' && f.task).map((f) => ({ t: f.task.id || f.task, st: f.status || [] }));
      if (fails.length) out.taskFail[t.id] = fails;
      // what a kill objective wants you to use or wear: weapons (any one), weapon parts and gear (each inner list is one
      // combination, any one combination will do), and gear you must not wear
      const ids = (a) => (Array.isArray(a) ? a.map((x) => (x && x.id) || x).filter((x) => typeof x === 'string') : []);
      for (const o of t.objectives) {
        if (!o || !o.id) continue;
        const g = { w: ids(o.usingWeapon), wm: (o.usingWeaponMods || []).map(ids).filter((x) => x.length), wear: (o.wearing || []).map(ids).filter((x) => x.length), nwear: ids(o.notWearing) };
        if (g.w.length || g.wm.length || g.wear.length || g.nwear.length) out.taskGear[o.id] = g;
      }
      // where each objective is (map id -> [x, z] spots), for objectives the built-in quest list has no position for
      for (const o of t.objectives) {
        const z = {};
        for (const zn of o.zones || []) { const m = zn && ((zn.map && (zn.map.id || zn.map)) || ''); const pz = zn && zn.position; if (m && pz && isFinite(pz.x) && isFinite(pz.z)) (z[m] ||= []).push([+(+pz.x).toFixed(1), +(+pz.z).toFixed(1), ...(isFinite(pz.y) ? [+(+pz.y).toFixed(1)] : [])]); }
        for (const pl of o.possibleLocations || []) { const m = pl && ((pl.map && (pl.map.id || pl.map)) || ''); for (const pz of (pl && pl.positions) || []) if (m && pz && isFinite(pz.x) && isFinite(pz.z)) (z[m] ||= []).push([+(+pz.x).toFixed(1), +(+pz.z).toFixed(1), ...(isFinite(pz.y) ? [+(+pz.y).toFixed(1)] : [])]); }
        if (Object.keys(z).length && o.id) out.objZones[o.id] = z;
      }
    }
    for (const m of Object.values((maps && (maps.maps || maps)) || {})) if (m && m.id && m.normalizedName) out.mapIds[m.id] = m.normalizedName;
    mem[mode] = out;
    try { await fs.promises.writeFile(file, JSON.stringify(out)); } catch { /* not fatal */ }
    return out;
  } catch (e) {
    if (cached) return (mem[mode] = { ...cached, stale: true });
    throw e;
  }
}

/* ---------- item pictures (Tarkov.dev's stash-grid images), downloaded once and kept in userData/icons ---------- */
const iconMem = new Map();
async function itemIcon(id) {
  if (!/^[a-f0-9]{24}$/.test(id)) return null;
  if (iconMem.has(id)) return iconMem.get(id);
  const dir = path.join(app.getPath('userData'), 'icons'), file = path.join(dir, id + '.webp');
  let buf = null;
  try { buf = await fs.promises.readFile(file); } catch { /* not yet */ }
  if (!buf) {
    try { const r = await net.fetch(`https://assets.tarkov.dev/${id}-grid-image.webp`); if (r.ok) { buf = Buffer.from(await r.arrayBuffer()); await fs.promises.mkdir(dir, { recursive: true }); await fs.promises.writeFile(file, buf); } } catch { /* offline */ }
  }
  const url = buf ? 'data:image/webp;base64,' + buf.toString('base64') : null;
  if (url) { if (iconMem.size > 600) iconMem.clear(); iconMem.set(id, url); }
  return url;
}
async function itemIcons(ids) {
  const list = [...new Set((Array.isArray(ids) ? ids : []).map(String))].slice(0, 600), out = {};
  for (let i = 0; i < list.length; i += 8) await Promise.all(list.slice(i, i + 8).map(async (id) => { out[id] = await itemIcon(id); }));
  return out;
}

function setup(boardGetter) {
  getBoard = boardGetter;
  ipcMain.handle('stash:data', (_e, mode, fresh) => stashData(mode, !!fresh));
  // Admin: forget the saved Tarkov.dev items and quest data (quest spots, requirements) and download them again
  ipcMain.handle('stash:refresh', async (_e, mode) => {
    mode = mode === 'pve' ? 'pve' : 'regular'; delete mem[mode];
    try { await fs.promises.unlink(path.join(app.getPath('userData'), `stash-${mode}.json`)); } catch { /* none saved */ }
    return stashData(mode);
  });
  ipcMain.handle('icons:get', (_e, ids) => itemIcons(ids));
  ipcMain.handle('stash:show', (_e, data) => showCard(data));
  ipcMain.handle('stash:cardOff', (_e, off) => { cardOff = !!off; if (off && card && !card.isDestroyed()) card.hide(); return cardOff; });
  ipcMain.handle('stash:test', async (_e, bytes, x, y) => scanAt(nativeImage.createFromBuffer(Buffer.from(bytes)), +x, +y));
  ipcMain.handle('shot:extracts', async (_e, src) => {
    let img = null;
    if (typeof src === 'string') { if (!/\.(png|jpe?g|bmp)$/i.test(src)) return null; const f = src.replace(/^~(?=[\\/])/, app.getPath('home')); img = nativeImage.createFromPath(f); }
    else if (src) img = nativeImage.createFromBuffer(Buffer.from(src));
    if (!img || img.isEmpty()) return null;
    return readExtracts(img);
  });
  ipcMain.handle('shot:build', async (_e, src) => {
    if (typeof src !== 'string' || !/\.(png|jpe?g|bmp)$/i.test(src)) return { error: 'pick a PNG or JPG screenshot' };
    const img = nativeImage.createFromPath(src.replace(/^~(?=[\\/])/, app.getPath('home')));
    if (!img || img.isEmpty()) return { error: 'that picture could not be opened' };
    try { return await readBuild(img); } catch (e) { ocrErr(e); return { error: 'the screenshot could not be read' }; }
  });
  // the airdrop plane in a raid screenshot: where it is in the picture (the app works out the direction)
  ipcMain.handle('shot:plane', async (_e, src) => {
    if (typeof src !== 'string' || !/\.(png|jpe?g|bmp)$/i.test(src)) return null;
    const img = nativeImage.createFromPath(src.replace(/^~(?=[\\/])/, app.getPath('home')));
    if (!img || img.isEmpty()) return null;
    // shrink first (native, quick): the finder works at about 1280 wide anyway, and it keeps the app from stalling
    const big = img.getSize(), sm = big.width > 1400 ? img.resize({ width: 1280, quality: 'good' }) : img, { width: W, height: H } = sm.getSize();
    try { return findPlane(sm.toBitmap(), W, H); } catch (e) { return null; }
  });
  ipcMain.handle('shot:spectate', async (_e, src) => {
    if (typeof src !== 'string' || !/\.(png|jpe?g|bmp)$/i.test(src)) return null;
    const img = nativeImage.createFromPath(src.replace(/^~(?=[\\/])/, app.getPath('home')));
    if (!img || img.isEmpty()) return null;
    const g = readSpectate(img); if (!g) return null;
    try {
      const lw = await lineReader();
      for (const th of [150, 115]) { const t = ((await lw.recognize(grayPng(img.crop(g.box), 3 / g.k, th), {}, { text: true })).data.text || '').replace(/[\r\n]+/g, ' ').trim(); if (/[A-Za-z0-9]{3,}/.test(t)) return { name: t }; }
    } catch (e) { ocrErr(e); }
    return { name: '' };
  });
  ipcMain.handle('shot:menu', async (_e, src, opts) => {
    if (typeof src !== 'string' || !/\.(png|jpe?g|bmp)$/i.test(src)) return null;
    const img = nativeImage.createFromPath(src.replace(/^~(?=[\\/])/, app.getPath('home')));
    if (!img || img.isEmpty()) return null;
    if (opts && opts.raid) return (await readTaskList(img)) || readInventoryOpen(img); // in raid only the inventory (or its Tasks tab) can be open
    if (opts && opts.quests) { // reading old screenshots: quest data only (a trader's quest page and task list, the Tasks tab)
      const t0 = Date.now(), tr = await readTraders(img);
      let res = null;
      if (tr) { const [q, list] = await Promise.all([readQuestPage(img).catch(() => null), readTraderTasks(img).catch(() => null)]); if (q || (list && list.length)) res = { kind: 'traders', traders: [], quest: q || undefined, taskList: list && list.length ? list : undefined }; }
      else res = await readTaskList(img);
      if (res) res.ms = Date.now() - t0;
      return res;
    }
    const t0 = Date.now(), money = readMoney(img).catch(() => null);
    const tr = await readTraders(img);
    let res;
    if (tr) { const [q, list] = await Promise.all([readQuestPage(img).catch(() => null), readTraderTasks(img).catch(() => null)]); if (q) tr.quest = q; if (list && list.length) tr.taskList = list; res = tr; }
    else res = (await readHideout(img)) || (await readTaskList(img)) || (await readInventoryOpen(img));
    const m = await money;
    if (m) res = res ? Object.assign(res, { money: m }) : { kind: 'money', money: m };
    if (res) res.ms = Date.now() - t0;
    return res;
  });
  ipcMain.handle('stash:scanShot', async (_e, src, shorts) => {
    let img = null;
    if (typeof src === 'string') { if (!/\.(png|jpe?g|bmp)$/i.test(src)) throw new Error('not a picture'); img = nativeImage.createFromPath(src.replace(/^~(?=[\\/])/, app.getPath('home'))); }
    else if (src) img = nativeImage.createFromBuffer(Buffer.from(src));
    if (!img || img.isEmpty()) throw new Error('that picture could not be opened');
    const t0 = Date.now(), [r, money] = await Promise.all([readStashShot(img, Array.isArray(shorts) ? shorts.slice(0, 20000) : []), readMoney(img).catch(() => null)]);
    r.money = money; r.ms = Date.now() - t0;
    return r;
  });
  ipcMain.handle('stash:hotkey', () => (hotkey && globalShortcut.isRegistered(hotkey) ? hotkey : ''));
  ipcMain.handle('stash:setHotkey', (_e, accel) => {
    accel = String(accel || HOTKEY).slice(0, 60);
    if (accel === hotkey && globalShortcut.isRegistered(hotkey)) return { ok: true, key: hotkey };
    let ok = false; try { ok = globalShortcut.register(accel, onHotkey); } catch { ok = false; }
    if (!ok) return { ok: false, key: hotkey };
    if (hotkey && hotkey !== accel) { try { globalShortcut.unregister(hotkey); } catch { /* gone */ } }
    hotkey = accel; return { ok: true, key: hotkey };
  });
  ipcMain.handle('stash:live', (_e, on, opts) => {
    if (opts && Array.isArray(opts.shorts)) liveShorts = opts.shorts.slice(0, 20000);
    return on == null ? liveOn : setLive(on);
  });
  ipcMain.handle('stash:liveBoxes', (_e, d) => {
    if (!liveOn || !d || d.seq !== liveSeq) return; // a newer read is on its way, or the overlay was turned off
    const boxes = (Array.isArray(d.boxes) ? d.boxes : []).slice(0, 400);
    toOverlay({ state: boxes.length ? 'on' : 'none', boxes });
  });
  ipcMain.handle('card:size', (_e, h) => placeCard(h));
  try { globalShortcut.register(HOTKEY, onHotkey); } catch { /* taken by another app */ }
  try { globalShortcut.register(LIVE_KEY, () => setLive(!liveOn)); } catch { /* taken by another app */ }
}
function shutdown() { liveOn = false; holdHideKey(false); [...new Set([ocrWorker, lineWorker, digitWorker, ...(stashPool ? stashPool.all : [])])].forEach((w) => w && w.terminate().catch(() => {})); ocrWorker = lineWorker = digitWorker = null; stashPool = null; }

module.exports = { setup, shutdown, setLowUse, HOTKEY, LIVE_KEY };
