'use strict';
/* Finds the airdrop plane in a raid screenshot: a small dark shape with open sky all round it.
   Works on a BGRA bitmap (what Electron's nativeImage.toBitmap() gives). Returns where it is as a fraction of the
   picture (u across, v down) or null. Nothing here knows about the game; the app turns (u, v) into a direction. */

function findPlane(bmp, W, H) {
  // shrink to about 1280 wide: averaging blocks also smooths out noise and compression speckle
  const s = Math.max(1, Math.round(W / 1280)), w = Math.floor(W / s), h = Math.floor(H / s);
  if (w < 40 || h < 30) return null;
  const g = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let t = 0;
    for (let j = 0; j < s; j++) { let i = ((y * s + j) * W + x * s) * 4; for (let k = 0; k < s; k++, i += 4) t += 0.114 * bmp[i] + 0.587 * bmp[i + 1] + 0.299 * bmp[i + 2]; }
    g[y * w + x] = t / (s * s);
  }
  // the bottom of the screen holds the HUD and the ground: only look in the top 80%
  const hh = Math.floor(h * 0.8);
  // sky: bright and smooth (next to its neighbours)
  const sky = new Uint8Array(w * h);
  for (let y = 1; y < hh - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, v = g[i];
    if (v < 85) continue;
    const d = Math.max(Math.abs(v - g[i - 1]), Math.abs(v - g[i + 1]), Math.abs(v - g[i - w]), Math.abs(v - g[i + w]));
    if (d < 7) sky[i] = 1;
  }
  // running sums, so the sky share and brightness around any spot are quick to get
  const W1 = w + 1, cnt = new Float64Array(W1 * (hh + 1)), lum = new Float64Array(W1 * (hh + 1));
  for (let y = 0; y < hh; y++) { let a = 0, b = 0; for (let x = 0; x < w; x++) { const i = y * w + x; a += sky[i]; b += sky[i] ? g[i] : 0; cnt[(y + 1) * W1 + x + 1] = cnt[y * W1 + x + 1] + a; lum[(y + 1) * W1 + x + 1] = lum[y * W1 + x + 1] + b; } }
  const box = (A, x0, y0, x1, y1) => { x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(w, x1); y1 = Math.min(hh, y1); if (x1 <= x0 || y1 <= y0) return 0; return A[y1 * W1 + x1] - A[y0 * W1 + x1] - A[y1 * W1 + x0] + A[y0 * W1 + x0]; };
  const area = (x0, y0, x1, y1) => Math.max(0, Math.min(w, x1) - Math.max(0, x0)) * Math.max(0, Math.min(hh, y1) - Math.max(0, y0));
  // candidates: not sky, clearly darker than the sky around, and mostly sky around
  const R = 12, cand = new Uint8Array(w * h);
  for (let y = 2; y < hh - 2; y++) for (let x = 2; x < w - 2; x++) {
    const i = y * w + x; if (sky[i]) continue;
    const n = box(cnt, x - R, y - R, x + R + 1, y + R + 1), a = area(x - R, y - R, x + R + 1, y + R + 1);
    if (n < a * 0.6) continue;
    const m = box(lum, x - R, y - R, x + R + 1, y + R + 1) / n;
    if (g[i] < m - 18) cand[i] = 1;
  }
  // join candidates into shapes; keep small shapes with open sky on every side of their box
  const seen = new Uint8Array(w * h), st = [];
  let best = null;
  for (let i0 = 0; i0 < w * hh; i0++) {
    if (!cand[i0] || seen[i0]) continue;
    st.length = 0; st.push(i0); seen[i0] = 1;
    let n = 0, sx = 0, sy = 0, x0 = w, y0 = h, x1 = 0, y1 = 0, dark = 0;
    while (st.length) {
      const i = st.pop(), x = i % w, y = (i / w) | 0; n++; sx += x; sy += y; dark += g[i];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const j of [i - 1, i + 1, i - w, i + w, i - w - 1, i - w + 1, i + w - 1, i + w + 1]) if (j >= 0 && j < w * hh && cand[j] && !seen[j]) { seen[j] = 1; st.push(j); }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (n < 2 || bw > w * 0.12 || bh > h * 0.12 || bw > bh * 8 || bh > bw * 4) continue;
    // the ring just outside the box: nearly all sky (a branch tip or a roof edge runs out through it)
    const p = 3, ox0 = x0 - p, oy0 = y0 - p, ox1 = x1 + p + 1, oy1 = y1 + p + 1;
    if (ox0 < 0 || oy0 < 0 || ox1 > w || oy1 > hh) continue;
    const ringA = area(ox0, oy0, ox1, oy1) - area(x0 - 1, y0 - 1, x1 + 2, y1 + 2);
    const ringN = box(cnt, ox0, oy0, ox1, oy1) - box(cnt, x0 - 1, y0 - 1, x1 + 2, y1 + 2);
    if (ringA <= 0 || ringA - ringN > Math.max(2, ringA * 0.03)) continue;
    const skyM = ringN ? (box(lum, ox0, oy0, ox1, oy1) - box(lum, x0 - 1, y0 - 1, x1 + 2, y1 + 2)) / ringN : 0;
    const contrast = skyM - dark / n, score = contrast * Math.sqrt(n);
    if (contrast < 20) continue;
    if (!best || score > best.score) best = { score, u: (sx / n + 0.5) / w, v: (sy / n + 0.5) / h, n, contrast };
  }
  return best && { u: +best.u.toFixed(4), v: +best.v.toFixed(4), size: best.n * s * s, contrast: Math.round(best.contrast), w: W, h: H };
}

module.exports = { findPlane };
