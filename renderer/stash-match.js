/* Stash helper: works out which item is under the cursor from the words read off the screen.
   Two kinds of text are used: the full-name tooltip the game shows next to a hovered item (best),
   and the short name printed in the top-right corner of every item (fallback).
   Pure functions, no DOM, so they can be tested on their own. */
(function (root) {
  'use strict';
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');

  function lev(a, b) {
    const m = a.length, n = b.length;
    if (!m) return n; if (!n) return m;
    let prev = new Array(n + 1), cur = new Array(n + 1);
    for (let j = 0; j <= n; j++) prev[j] = j;
    for (let i = 1; i <= m; i++) {
      cur[0] = i;
      for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      [prev, cur] = [cur, prev];
    }
    return prev[n];
  }
  function sim(a, b) {
    if (a === b) return 1;
    const m = Math.max(a.length, b.length);
    if (!m || Math.abs(a.length - b.length) > Math.max(2, m * 0.34)) return 0;
    return 1 - lev(a, b) / m;
  }
  /* characters the text reader mixes up (0/8/O, 1/l/I, 5/S, ...): swapping one for another costs a quarter */
  // digit/letter mix-ups only (and O/D): letters swapped for other letters are real differences ("smtte" is not "smile")
  const CONF = ['0oqd', '08', '1li', '17', '5s', '2z', '6gb', '4a', 'od'];
  const conf = (x, y) => CONF.some((g) => g.includes(x) && g.includes(y));
  function lev2(a, b) {
    const m = a.length, n = b.length; let prev = Array.from({ length: n + 1 }, (_, j) => j), cur = new Array(n + 1);
    for (let i = 1; i <= m; i++) {
      cur[0] = i;
      for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : conf(a[i - 1], b[j - 1]) ? 0.25 : 1));
      [prev, cur] = [cur, prev];
    }
    return prev[n];
  }
  /* An item label as printed: cut short when it doesn't fit ("Flash driv"), and in a crowded cell the reader can pick
     up a few stray marks from the picture before it ("eaaRipstop"). Scores 0..1 for how well text fits a short name. */
  function labelSim(t, k) {
    if (t === k) return 1;
    let best = k.length >= 3 && t.length >= 3 ? 1 - lev2(t, k) / Math.max(t.length, k.length) : 0;
    if (k.length >= 5 && t.length >= 4 && k.startsWith(t) && t.length >= k.length - 4) best = Math.max(best, 0.9 - 0.02 * (k.length - t.length));
    if (k.length >= 4 && t.endsWith(k) && t.length - k.length <= 4) best = Math.max(best, 0.9 - 0.02 * (t.length - k.length));
    if (k.length >= 6 && t.length >= 5 && k.endsWith(t)) best = Math.max(best, 0.86);
    // cut short and one letter misread ("Rlash driv" for Flash drive)
    if (k.length >= 6 && t.length >= 5 && t.length < k.length && lev2(t, k.slice(0, t.length)) <= 1) best = Math.max(best, 0.86 - 0.02 * (k.length - t.length));
    for (let d = 1; d <= 4 && t.length - d >= 4; d++) { const u = t.slice(d); if (k.startsWith(u) && u.length >= k.length - 3 && k.length >= 5) best = Math.max(best, 0.86 - 0.02 * d); }
    return best;
  }
  function lookupLabel(idx, text) {
    const t = norm(text); if (t.length < 3) return null;
    if (idx.short.has(t)) return { items: idx.short.get(t), sim: 1, key: t };
    let best = null;
    if (t.length === 3) { for (const k of idx.shortKeys) if (k.length === 3 && lev2(t, k) <= 0.25) return { items: idx.short.get(k), sim: 0.9, key: k }; return null; }
    for (const k of idx.shortKeys) { if (Math.abs(k.length - t.length) > 6) continue; const s = labelSim(t, k); if (s > (best ? best.sim : 0) || (best && s === best.sim && k.length > best.key.length)) best = { key: k, sim: s }; }
    return best && best.sim >= 0.8 ? { items: idx.short.get(best.key), sim: best.sim, key: best.key } : null;
  }

  /* items: [{ id, n: full name, s: short name, ... }] */
  function buildIndex(items) {
    const full = new Map(), short = new Map();
    const add = (map, k, it) => { if (!k) return; if (!map.has(k)) map.set(k, []); map.get(k).push(it); };
    items.forEach((it) => { add(full, norm(it.n), it); add(short, norm(it.s), it);
      // the reader often sees a hyphen as a 5 ("SG-C10" read "SG5C10"): match that spelling too
      if (/-/.test(it.s || '')) { const k = norm(String(it.s).replace(/-/g, '5')); if (k !== norm(it.s) && !short.has(k)) add(short, k, it); } });
    return { full, short, fullKeys: [...full.keys()], shortKeys: [...short.keys()] };
  }

  function lookup(idx, text, kind) {
    const t = norm(text); if (t.length < 2) return null;
    const map = kind === 'full' ? idx.full : idx.short;
    if (map.has(t)) return { items: map.get(t), sim: 1, key: t };
    if (t.length < (kind === 'full' ? 6 : 4)) return null;
    let best = null;
    for (const k of kind === 'full' ? idx.fullKeys : idx.shortKeys) { const s = sim(t, k); if (s > (best ? best.sim : 0)) best = { key: k, sim: s }; }
    return best && best.sim >= (kind === 'full' ? 0.8 : 0.75) ? { items: map.get(best.key), sim: best.sim, key: best.key } : null;
  }

  /* words: [{ text, x0, y0, x1, y1 }] in screen pixels; cursor {x,y}; cell = stash cell size in pixels */
  function candidates(words, cell) {
    // a word's box can come back stretched into the next cell ("KEK]" 90px wide where "KEK" is 19px): cap it at what
    // its letters could take up, or the item lands a cell too far right and pushes out the real one there
    const capW = (t) => (String(t).length * 0.13 + 0.1) * cell;
    const ws = words.filter((w) => w && String(w.text || '').trim()).map((w) => { const c = capW(String(w.text).trim()); return { ...w, x1: w.x1 - w.x0 > 1.6 * c ? w.x0 + c : w.x1, yc: (w.y0 + w.y1) / 2 }; });
    ws.sort((a, b) => a.yc - b.yc || a.x0 - b.x0);
    const lines = [];
    ws.forEach((w) => { const l = lines.find((L) => Math.abs(L.yc - w.yc) < cell * 0.22); if (l) l.ws.push(w); else lines.push({ yc: w.yc, ws: [w] }); });
    const out = [];
    lines.forEach((L) => {
      L.ws.sort((a, b) => a.x0 - b.x0);
      const segs = []; let seg = [];
      L.ws.forEach((w) => { if (seg.length && w.x0 - seg[seg.length - 1].x1 > cell * 0.3) { segs.push(seg); seg = []; } seg.push(w); });
      if (seg.length) segs.push(seg);
      segs.forEach((sg) => {
        for (let i = 0; i < sg.length; i++) for (let j = i; j < Math.min(sg.length, i + 5); j++) {
          const part = sg.slice(i, j + 1);
          out.push({ text: part.map((w) => w.text).join(' '), dark: part.every((w) => w.dark), tip: part.every((w) => w.tip), x0: part[0].x0, x1: part[part.length - 1].x1, y0: Math.min(...part.map((w) => w.y0)), y1: Math.max(...part.map((w) => w.y1)), whole: i === 0 && j === sg.length - 1, one: i === j });
        }
      });
    });
    return out;
  }

  /* passes: arrays of words, one per reading (each reading is grouped on its own so duplicates never interleave) */
  function pick(passes, cursor, cell, idx) {
    const cands = [].concat(...passes.map((ws) => candidates(ws, cell)));
    let best = null;
    const consider = (r) => { if (!best || r.score > best.score) best = r; };
    for (const c of cands) {
      // 1) the hover tooltip: a full item name on the game's near-black tooltip box, just beside the cursor
      if (c.dark && c.x0 > cursor.x - cell * 0.5 && c.x0 < cursor.x + cell * 1.6 && c.y0 > cursor.y - cell * 1.7 && c.y0 < cursor.y + cell * 1.2 && norm(c.text).length >= 5) {
        const f = lookup(idx, c.text, 'full');
        // a tooltip shows a full name: long, or several words (short names like "Helix" are not enough)
        if (f && f.items.some((it) => /\s/.test(String(it.n).trim()) || norm(it.n).length >= 9)) consider({ how: 'tooltip', items: f.items, text: c.text, sim: f.sim, score: 2 + f.sim + (c.tip ? 0.5 : 0) - Math.hypot(c.x0 - cursor.x, c.y0 - cursor.y) / (cell * 20) });
      }
      // 2) the item's own short name: above the cursor, its right edge at or right of it
      const dy = cursor.y - c.y0, dx = c.x1 - cursor.x;
      if (!c.dark && dy > -cell * 0.3 && dy < cell * 6 && dx > -cell * 0.3 && dx < cell * 6 && c.y1 < cursor.y + cell * 0.35) {
        const f = lookup(idx, c.text, 'short') || (norm(c.text).length >= 6 ? lookup(idx, c.text, 'full') : null);
        const score = f ? f.sim - (Math.max(0, dy) + 0.35 * Math.max(0, dx)) / (cell * 8) + (c.whole ? 0.02 : 0) : 0;
        if (f && score >= 0.55) consider({ how: 'label', items: f.items, text: c.text, sim: f.sim, score });
      }
    }
    return best;
  }

  /* Every item label on a whole screenshot. Each found item gets its box from its size in cells:
     the label's right edge is the item's right edge and its top sits just under the item's top. */
  function scanAll(passes, cell, idx, k) {
    k = k || cell / 63;
    const found = [];
    for (const ws of passes) for (const c of candidates(ws, cell)) {
      const t = norm(c.text); if (t.length < 2) continue;
      const exact = idx.short.get(t);
      // very short names ("SS" is the Aimpoint Standard Spacer) turn up inside other text all the time: a 1-2 letter
      // name only counts as a label standing on its own, a 3 letter one only as a single word read on its own
      if (exact && (t.length <= 2 ? !c.whole : t.length === 3 ? !c.one : false)) continue;
      const f = exact ? { items: exact, sim: 1 } : t.length >= 4 || (t.length === 3 && c.one) ? lookupLabel(idx, c.text) : null;
      if (!f || f.sim < 0.8) continue;
      // labels are right-aligned in their cell, so stray marks only ever come before a label, never after it:
      // a reading whose last word isn't the end of the name ("Paracord a") would put the box a cell too far right
      if (f.sim < 1) { const last = norm(c.text.split(/\s+/).pop()), key = norm(f.items[0].s); const e = last.slice(-1); if (last.length && !key.slice(-3).split('').some((ch) => ch === e || conf(ch, e))) continue; }
      const it = f.items[0], right = c.x1 + 1 * k, top = c.y0 - 4 * k;
      found.push({ item: it, alts: f.items.slice(1, 3), text: c.text, sim: f.sim, loose: f.sim < 0.84, whole: c.whole, tx0: c.x0, tx1: c.x1, ty: c.y0, x0: right - it.w * cell, y0: top, x1: right, y1: top + it.h * cell });
    }
    // a word inside a longer label that matched ("battery" in "Car battery") is not an item of its own
    const inner = (f) => found.some((g) => g !== f && g.sim >= 0.85 && Math.abs(g.ty - f.ty) < cell * 0.3 && g.tx0 <= f.tx0 + 2 && g.tx1 >= f.tx1 - 2 && norm(g.text).length > norm(f.text).length);
    for (let i = found.length - 1; i >= 0; i--) if (inner(found[i])) found.splice(i, 1);
    // one item per label spot: keep the best reading where boxes start at the same place
    found.sort((a, b) => b.sim - a.sim || (b.whole ? 1 : 0) - (a.whole ? 1 : 0) || norm(b.text).length - norm(a.text).length);
    const kept = [];
    for (const f of found) if (!kept.some((g) => Math.abs(g.x1 - f.x1) < cell * 0.35 && Math.abs(g.y0 - f.y0) < cell * 0.35)) kept.push(f);
    // snap each box to its own grid: the typical offset of its neighbours' edges, so one misread label can't skew it
    const mod = (v) => ((v % cell) + cell) % cell, med = (a) => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
    const circ = (vals, ref) => vals.map((v) => (v - ref > cell / 2 ? v - cell : ref - v > cell / 2 ? v + cell : v));
    kept.forEach((f) => {
      const near = kept.filter((g) => Math.abs(g.x1 - f.x1) < cell * 6 && Math.abs(g.y0 - f.y0) < cell * 6);
      if (near.length < 3) return;
      const px = med(circ(near.map((g) => mod(g.x1)), mod(f.x1))), py = med(circ(near.map((g) => mod(g.y0)), mod(f.y0)));
      const right = Math.round((f.x1 - px) / cell) * cell + px, top = Math.round((f.y0 - py) / cell) * cell + py;
      if (Math.abs(right - f.x1) < cell * 0.45 && Math.abs(top - f.y0) < cell * 0.45) { f.x0 += right - f.x1; f.x1 = right; f.y1 += top - f.y0; f.y0 = top; }
    });
    // two boxes over the same cells: keep the better reading
    const area = (a) => (a.x1 - a.x0) * (a.y1 - a.y0);
    const overlap = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
    // Items can be rotated, and built weapons are bigger or smaller than their base size. Every item's label sits at its
    // top-right corner, so a box that swallows another item's label is the wrong shape: try it turned, else shrink it
    // to the cells up to the nearest other label.
    const anchors = kept.map((g) => ({ g, x: g.x1 - cell * 0.15, y: g.y0 + cell * 0.15 }));
    const swallows = (f, b) => anchors.some((a) => a.g !== f && a.x > b.x0 + 2 && a.x < b.x1 - 2 && a.y > b.y0 + 2 && a.y < b.y1 - 2);
    for (const f of kept) {
      const w = Math.round((f.x1 - f.x0) / cell), h = Math.round((f.y1 - f.y0) / cell);
      if (!swallows(f, f)) continue;
      const rot = { x0: f.x1 - h * cell, y0: f.y0, x1: f.x1, y1: f.y0 + w * cell };
      if (w !== h && !swallows(f, rot)) { Object.assign(f, rot); f.rotated = true; continue; }
      // an ordinary item always has its own size (the other label is the misread one); only built weapons and
      // other big items change size, so only those are cut down to the space they have
      if (w * h <= 4) continue;
      let cw = 1, ch = 1;
      while (cw < Math.max(w, h) && !swallows(f, { x0: f.x1 - (cw + 1) * cell, y0: f.y0, x1: f.x1, y1: f.y0 + cell })) cw++;
      while (ch < Math.max(w, h) && !swallows(f, { x0: f.x1 - cw * cell, y0: f.y0, x1: f.x1, y1: f.y0 + (ch + 1) * cell })) ch++;
      Object.assign(f, { x0: f.x1 - cw * cell, y1: f.y0 + ch * cell }); f.sizeGuess = true;
    }
    const out = [];
    for (const f of kept) if (!out.some((g) => overlap(f, g) > 0.42 * Math.min(area(f), area(g)))) out.push(f);
    return out.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
  }


  /* Parts of the game's own screen that are never stash items: the equipment slots on the character
     (found by their headings), the secure pouch and special slots, and the quick-use bar.
     Returns rectangles [{x,y,width,height}] to skip. Sizes are in stash cells from each heading's top-left. */
  const CHROME = [
    [['EARPIECE', 'HEADWEAR', 'FACECOVER', 'EYEWEAR'], 2.2, 2.4], [['ARMBAND', 'DOGTAG'], 2.2, 1.25],
    [['BODYARMOR'], 2.3, 2.45], [['HOLSTER', 'SHEATH', 'SCABBARD'], 2.2, 2.5], [['ONSLING', 'ONBACK'], 5.1, 2.5],
    [['TACTICALRIG', 'BACKPACK'], 2.2, 2.45], [['SPECIALSLOTS'], 2.9, 2.7], [['POUCH'], 7.4, 2.5], [['QUICKUSE'], 13.6, 1.8, 0.4],
  ];
  function chromeSkips(words, cell) {
    const ws = words.filter((w) => w && w.text).map((w) => ({ ...w, yc: (w.y0 + w.y1) / 2 })).sort((a, b) => a.yc - b.yc || a.x0 - b.x0);
    const lines = [];
    ws.forEach((w) => { const l = lines.find((L) => Math.abs(L.yc - w.yc) < cell * 0.2); if (l) l.ws.push(w); else lines.push({ yc: w.yc, ws: [w] }); });
    const out = [];
    for (const L of lines) {
      L.ws.sort((a, b) => a.x0 - b.x0);
      for (let i = 0; i < L.ws.length; i++) {
        let txt = '';
        for (let j = i; j < Math.min(L.ws.length, i + 3); j++) {
          if (j > i && L.ws[j].x0 - L.ws[j - 1].x1 > cell * 0.4) break;
          txt += String(L.ws[j].text).toUpperCase().replace(/[^A-Z]/g, '');
          const hit = CHROME.find(([keys]) => keys.includes(txt));
          if (hit) { const [, w, h, back = 0.15] = hit, x0 = L.ws[i].x0 - back * cell, y0 = L.ws[i].y0 - 0.15 * cell; out.push({ x: x0, y: y0, width: w * cell + back * cell, height: h * cell }); }
        }
      }
    }
    return out;
  }

  root.StashMatch = { norm, lev, sim, labelSim, lookupLabel, buildIndex, lookup, candidates, pick, scanAll, chromeSkips };
})(typeof window !== 'undefined' ? window : module.exports);
