'use strict';
/* Build maker: the best set of parts for a gun, for a goal (lowest recoil, best ergonomics, or both) within a budget.
   The game's sums: ergonomics = gun + every part's ergonomics; recoil = gun's recoil × (1 + every part's recoil change).
   Both add up part by part, so each part's subtree (the part plus whatever fits in its slots) is solved once: a short
   list of its best trade-offs between cost and score. Lists combine slot by slot, up the tree, to the gun. Parts that
   can't go together (conflicts) are ruled out as lists combine, since any two parts meet where their branches join;
   a last check after that redoes the build without a clashing part, just in case. Plain functions on plain data, so
   it runs the same in the app and in a test. */
(function (root) {
  const K = 28; // trade-off points kept per list (more = closer to the true best, slower)
  const GOALS = { recoil: [1, 0.08], ergo: [0.08, 1], balanced: [1, 1] }; // weights: [recoil (per % of change), ergonomics]

  // keep only points nobody beats (cheaper and better), at most K, spread across the price range
  function prune(pts) {
    pts.sort((a, b) => a.c - b.c || b.v - a.v);
    const out = []; let best = -Infinity;
    for (const p of pts) if (p.v > best + 1e-9) { out.push(p); best = p.v; }
    if (out.length <= K) return out;
    const keep = [out[0]];
    for (let i = 1; i < K - 1; i++) keep.push(out[Math.round(i * (out.length - 1) / (K - 1))]);
    keep.push(out[out.length - 1]);
    return keep.filter((p, i) => i === 0 || p !== keep[i - 1]);
  }

  const NONE = { ids: [], cf: new Set() };
  // two partial builds clash if any part of one is on the other's "can't be used with" list
  const clash = (p, q) => q.ids.some((x) => p.cf.has(x)) || p.ids.some((x) => q.cf.has(x));
  const joinSets = (p, q, extra) => { const cf = new Set(p.cf); q.cf.forEach((x) => cf.add(x)); if (extra) extra.forEach((x) => cf.add(x)); return cf; };

  function solve(opt) {
    const { items, gunId, price, pins, bans } = opt, w = GOALS[opt.goal] || GOALS.balanced, memo = new Map(), stack = new Set();
    const val = (it) => { const m = it.mod || {}; return w[0] * -(+m.r || 0) * 100 + w[1] * (+m.e || 0); };
    const cfOf = new Map(), cfs = (id) => { let c = cfOf.get(id); if (!c) { c = new Set((items.get(id) || {}).cf || []); cfOf.set(id, c); } return c; };
    function itemFront(id, depth) {
      if (memo.has(id)) return memo.get(id);
      const it = items.get(id); if (!it) return null;
      if (stack.has(id) || depth > 12) return [{ c: 0, v: 0, ch: [], ...NONE }]; // a loop in the data: go no deeper
      stack.add(id);
      let acc = [{ c: 0, v: 0, ch: [], ...NONE }];
      for (const [name, req, allowed] of it.sl || []) {
        const sf = slotFront(name, req, allowed, depth);
        if (!sf || !sf.length) { acc = null; break; } // a slot that must be filled and can't be
        const next = [];
        for (const p of acc) for (const q of sf) if (!clash(p, q)) next.push({ c: p.c + q.c, v: p.v + q.v, p, q });
        if (!next.length) { acc = null; break; }
        acc = prune(next).map((x) => ({ c: x.c, v: x.v, ch: x.p.ch.concat([x.q]), ids: x.p.ids.concat(x.q.ids), cf: joinSets(x.p, x.q) }));
      }
      stack.delete(id); memo.set(id, acc); return acc;
    }
    function slotFront(name, req, allowed, depth) {
      const pinned = allowed.filter((a) => pins.has(a));
      const cands = (pinned.length ? pinned : allowed).filter((a) => !bans.has(a) && items.has(a));
      const pts = (!req && !pinned.length) ? [{ c: 0, v: 0, slot: name, id: null, ...NONE }] : [];
      const tryAll = (allowUnsold) => { for (const a of cands) {
        const pr = price(a); if (!pr && !allowUnsold) continue;
        const cost = pr ? pr.c : Math.max(1, +(items.get(a).base || 0)) * 3; // nobody sells it: count it dear
        const sub = itemFront(a, depth + 1); if (!sub) continue;
        const own = val(items.get(a)), me = { ids: [a], cf: cfs(a) };
        for (const s of sub) if (!clash(me, s)) pts.push({ c: cost + s.c, v: own + s.v, slot: name, id: a, sub: s, unsold: !pr });
      } };
      tryAll(false);
      if (!pts.length && (req || pinned.length)) tryAll(true); // a required slot only unsold parts fit
      if (!pts.length) return null;
      return prune(pts).map((x) => (x.id ? { ...x, ids: [x.id].concat(x.sub.ids), cf: joinSets(x.sub, NONE, cfs(x.id)) } : x));
    }
    const front = itemFront(gunId, 0);
    if (!front) return null;
    const ok = front.filter((p) => p.c <= opt.budget);
    if (!ok.length) return { over: true, cheapest: front[0].c };
    return { point: ok.reduce((a, b) => (b.v > a.v ? b : a)) };
  }

  // the parts in a solved build, in slot order, with where each sits
  function partsOf(point, items, path) {
    const out = [];
    for (const q of point.ch || []) {
      if (!q.id) continue;
      out.push({ slot: q.slot, path: path || '', id: q.id, unsold: !!q.unsold });
      out.push(...partsOf(q.sub, items, (path ? path + ' › ' : '') + ((items.get(q.id) || {}).s || '')));
    }
    return out;
  }
  function conflictOf(parts, items) {
    const ids = parts.map((p) => p.id);
    for (let i = 0; i < ids.length; i++) { const a = items.get(ids[i]), cf = new Set(a.cf || []);
      for (let j = 0; j < ids.length; j++) if (i !== j && (cf.has(ids[j]) || (items.get(ids[j]).cf || []).includes(ids[i]))) return [ids[i], ids[j]]; }
    return null;
  }

  /* opt: { items: Map id → item ({mod:{e,r}, sl, cf, base, s, n}), gunId, goal, budget, price(id) → {c, how} or null,
     pins: ids that must be used, bans: ids to leave out } → { parts, sumE, sumR, cost, score } or { over, cheapest } or null */
  function make(opt) {
    const pins = new Set(opt.pins || []), bans0 = new Set(opt.bans || []);
    let tries = [bans0], best = null, rounds = 0;
    while (tries.length && rounds++ < 12) {
      const bans = tries.shift(), r = solve({ ...opt, pins, bans });
      if (!r) continue;
      if (r.over) { if (!best) best = r; continue; }
      const parts = partsOf(r.point, opt.items), clash = conflictOf(parts, opt.items);
      if (!clash) { if (!best || best.over || r.point.v > best.score) best = { parts, score: r.point.v, cost: r.point.c }; continue; }
      // two parts that can't go together: try without each (a pinned part stays)
      for (const x of clash) if (!pins.has(x)) tries.push(new Set([...bans, x]));
    }
    if (!best || best.over) return best;
    let e = 0, rr = 0; for (const p of best.parts) { const m = (opt.items.get(p.id) || {}).mod || {}; e += +m.e || 0; rr += +m.r || 0; }
    return { ...best, sumE: e, sumR: rr };
  }

  const api = { make, GOALS };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.BuildOpt = api;
})(typeof window !== 'undefined' ? window : this);
