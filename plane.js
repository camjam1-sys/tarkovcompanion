'use strict';
/* Finds the airdrop plane, or a crate coming down under its parachute, in a raid screenshot: a small shape that
   stands out from the sky (darker, or a different colour) with open sky all round it.
   Works on a BGRA bitmap (what Electron's nativeImage.toBitmap() gives). Returns where it is as a fraction of the
   picture (u across, v down), what it looks like (kind: 'plane' or 'crate'), or null. Nothing here knows about the
   game; the app turns (u, v) into a direction. */

function findPlane(bmp, W, H) {
  // shrink to about 1280 wide: averaging blocks also smooths out noise and compression speckle
  const s = Math.max(1, Math.round(W / 1280)), w = Math.floor(W / s), h = Math.floor(H / s);
  if (w < 40 || h < 30) return null;
  const R = new Float32Array(w * h), G = new Float32Array(w * h), B = new Float32Array(w * h), g = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, gg = 0, b = 0;
    for (let j = 0; j < s; j++) { let i = ((y * s + j) * W + x * s) * 4; for (let k = 0; k < s; k++, i += 4) { b += bmp[i]; gg += bmp[i + 1]; r += bmp[i + 2]; } }
    const n = s * s, o = y * w + x; R[o] = r / n; G[o] = gg / n; B[o] = b / n; g[o] = 0.299 * R[o] + 0.587 * G[o] + 0.114 * B[o];
  }
  // the bottom of the screen holds the HUD and the ground: only look in the top 80%
  const hh = Math.floor(h * 0.8);
  const smooth = (i) => Math.max(Math.abs(g[i] - g[i - 1]), Math.abs(g[i] - g[i + 1]), Math.abs(g[i] - g[i - w]), Math.abs(g[i] - g[i + w])) < 7;
  // the sky's colour on each row (it shades from top to horizon): the middle value of that row's bright, smooth pixels
  const ref = new Float32Array(hh * 3).fill(-1), med = (a) => { a.sort((p, q) => p - q); return a[a.length >> 1]; };
  for (let y = 1; y < hh - 1; y++) {
    const r = [], gg = [], b = [];
    for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (g[i] >= 85 && smooth(i)) { r.push(R[i]); gg.push(G[i]); b.push(B[i]); } }
    if (r.length >= w * 0.1) { ref[y * 3] = med(r); ref[y * 3 + 1] = med(gg); ref[y * 3 + 2] = med(b); }
  }
  let first = -1; for (let y = 0; y < hh; y++) if (ref[y * 3] >= 0) { first = y; break; }
  if (first < 0) return null; // no sky in the picture
  for (let y = 0; y < hh; y++) if (ref[y * 3] < 0) { const f = y < first ? first : y - 1; ref[y * 3] = ref[f * 3]; ref[y * 3 + 1] = ref[f * 3 + 1]; ref[y * 3 + 2] = ref[f * 3 + 2]; }
  const cd = (i, r, gg, b) => Math.hypot(R[i] - r, G[i] - gg, B[i] - b);
  // sky: bright, smooth and the sky's colour for that row (so a white or coloured canopy isn't taken for sky)
  const sky = new Uint8Array(w * h);
  for (let y = 1; y < hh - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (g[i] >= 85 && smooth(i) && cd(i, ref[y * 3], ref[y * 3 + 1], ref[y * 3 + 2]) < 22) sky[i] = 1;
  }
  // running sums, so the sky share and the sky's colour around any spot are quick to get
  const W1 = w + 1, N = W1 * (hh + 1), cnt = new Float64Array(N), sr = new Float64Array(N), sg = new Float64Array(N), sb = new Float64Array(N);
  for (let y = 0; y < hh; y++) {
    let a = 0, r = 0, gg = 0, b = 0;
    for (let x = 0; x < w; x++) {
      const i = y * w + x, k = (y + 1) * W1 + x + 1, u = y * W1 + x + 1;
      if (sky[i]) { a++; r += R[i]; gg += G[i]; b += B[i]; }
      cnt[k] = cnt[u] + a; sr[k] = sr[u] + r; sg[k] = sg[u] + gg; sb[k] = sb[u] + b;
    }
  }
  const box = (A, x0, y0, x1, y1) => { x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(w, x1); y1 = Math.min(hh, y1); if (x1 <= x0 || y1 <= y0) return 0; return A[y1 * W1 + x1] - A[y0 * W1 + x1] - A[y1 * W1 + x0] + A[y0 * W1 + x0]; };
  const area = (x0, y0, x1, y1) => Math.max(0, Math.min(w, x1) - Math.max(0, x0)) * Math.max(0, Math.min(hh, y1) - Math.max(0, y0));
  // candidates: clearly unlike the row's sky (darker or another colour). Whether there's open sky round a shape is
  // checked once it's joined up, so a big canopy counts as well as a speck of a plane
  const cand = new Uint8Array(w * h), dark = new Uint8Array(w * h), diff = new Float32Array(w * h);
  for (let y = 2; y < hh - 2; y++) {
    const r = ref[y * 3], gg = ref[y * 3 + 1], b = ref[y * 3 + 2], l = 0.299 * r + 0.587 * gg + 0.114 * b;
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x; if (sky[i]) continue;
      const d = cd(i, r, gg, b);
      if (d > 30) { cand[i] = 1; diff[i] = d; if (g[i] < l - 18) dark[i] = 1; }
    }
  }
  // join candidates into shapes; keep small shapes with open sky on every side of their box
  const seen = new Uint8Array(w * h), st = [];
  let best = null;
  for (let i0 = 0; i0 < w * hh; i0++) {
    if (!cand[i0] || seen[i0]) continue;
    st.length = 0; st.push(i0); seen[i0] = 1;
    let n = 0, sx = 0, sy = 0, x0 = w, y0 = h, x1 = 0, y1 = 0, dsum = 0, nd = 0;
    while (st.length) {
      const i = st.pop(), x = i % w, y = (i / w) | 0; n++; sx += x; sy += y; dsum += diff[i]; nd += dark[i];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const j of [i - 1, i + 1, i - w, i + w, i - w - 1, i - w + 1, i + w - 1, i + w + 1]) if (j >= 0 && j < w * hh && cand[j] && !seen[j]) { seen[j] = 1; st.push(j); }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (n < 2 || bw > w * 0.08 || bh > h * 0.14 || bw > bh * 8 || bh > bw * 4) continue;
    // the ring just outside the box: nearly all sky (a branch tip or a roof edge runs out through it)
    const p = 3, ox0 = x0 - p, oy0 = y0 - p, ox1 = x1 + p + 1, oy1 = y1 + p + 1;
    if (ox0 < 0 || oy0 < 0 || ox1 > w || oy1 > hh) continue;
    const ringA = area(ox0, oy0, ox1, oy1) - area(x0 - 1, y0 - 1, x1 + 2, y1 + 2);
    const ringN = box(cnt, ox0, oy0, ox1, oy1) - box(cnt, x0 - 1, y0 - 1, x1 + 2, y1 + 2);
    if (ringA <= 0 || ringA - ringN > Math.max(2, ringA * 0.03)) continue;
    const contrast = dsum / n, score = contrast * Math.sqrt(n);
    if (contrast < 45) continue; // a cloud's shading is softer than this
    if (!best || score > best.score) best = { score, u: (sx / n + 0.5) / w, v: (sy / n + 0.5) / h, n, contrast, bw, bh, darkShare: nd / n };
  }
  if (!best) return null;
  // what it looks like: the plane is a dark, wide shape (wings, or a long body from the side); a canopy with its lines
  // and crate hanging under it stands taller, and a canopy is often lighter or coloured
  const tall = best.bh / best.bw, kind = best.darkShare >= 0.7 && tall < 0.6 ? 'plane' : (tall >= 0.75 || best.darkShare < 0.5) ? 'crate' : 'plane';
  return { u: +best.u.toFixed(4), v: +best.v.toFixed(4), kind, size: best.n * s * s, contrast: Math.round(best.contrast), w: W, h: H };
}

module.exports = { findPlane };
