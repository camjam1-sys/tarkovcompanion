// Turns Tarkov.dev's map data (regular = PvP, pve) into what the Bosses tab shows: who spawns where, how often,
// with how many guards, health per body part, and what they carry. Pure functions, no Electron.
const ASSET = /^https:\/\/assets\.tarkov\.dev\//;
const WORN = /^(FirstPrimaryWeapon|SecondPrimaryWeapon|Holster|Scabbard|ArmorVest|TacticalVest|Headwear|FaceCover|Eyewear|Earpiece|Backpack|ArmBand)$/;
const list = (v) => (Array.isArray(v) ? v : Object.values(v || {}));
const idOf = (x) => String((x && typeof x === 'object' ? x.id : x) || '');
const pretty = (s) => String(s || '').replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const PARTS = { Head: 'head', Chest: 'chest', Stomach: 'stomach', LeftArm: 'larm', RightArm: 'rarm', LeftLeg: 'lleg', RightLeg: 'rleg' };

function mobOut(id, m, L) {
  const hp = {}; for (const h of list(m.health)) { const k = PARTS[String(h.id || '')]; if (k && +h.max > 0) hp[k] = +h.max; }
  const items = new Map(); // how often it's found on them, in percent (the highest, if it's listed per difficulty)
  for (const it of list(m.items)) { const i = idOf(it.item || it.id), p = +((it.attributes || {}).prevalence) || 0; if (i) items.set(i, Math.max(items.get(i) || 0, p)); }
  const worn = new Set(); for (const e of list(m.equipment)) if (WORN.test(String((e.attributes || {}).slot || ''))) { const i = idOf(e.item); if (i) worn.add(i); }
  const img = [m.imagePosterLink, m.imagePortraitLink].map((u) => (ASSET.test(u || '') ? u : ''));
  return { id, n: String(L[m.name] || L[id] || pretty(m.normalizedName) || id).slice(0, 60), slug: String(m.normalizedName || ''), img: img[1] || img[0], big: img[0] || img[1], hp, items: [...items], worn: [...worn] };
}
// guards in one spawn: each kind with the fewest and most that come along
function guardsOf(spawn) {
  const g = new Map();
  for (const e of list(spawn.escorts)) {
    const id = idOf(e.mob || e.boss), am = list(e.amount).filter((a) => a && +a.chance > 0).map((a) => +a.count || 0); if (!id || !am.length) continue;
    const o = g.get(id) || [0, 0]; g.set(id, [o[0] + Math.min(...am), o[1] + Math.max(...am)]);
  }
  return g;
}
function read(json, L) { // boss id -> map name -> what happens there
  const d = (json && (json.data || json)) || {}, out = new Map();
  for (const m of list(d.maps)) {
    const map = String(L[m.name] || pretty(m.normalizedName)).slice(0, 40);
    for (const s of list(m.bosses)) {
      const id = idOf(s.mob || s.boss), ch = Math.round((+s.spawnChance || 0) * 100); if (!id || !ch) continue;
      const gs = guardsOf(s), who = [[id, gs, '']];
      // Knight's two partners are bosses too, but the data lists them as his guards
      for (const k of gs.keys()) if (/^follower(BigPipe|BirdEye)$/i.test(k)) who.push([k, new Map(), id]);
      for (const [bid, g, withId] of who) {
        if (!out.has(bid)) out.set(bid, new Map());
        const by = out.get(bid), o = by.get(map) || { lo: 100, hi: 0, g: new Map(), z: new Set(), t: [], w: withId, trig: false }; by.set(map, o);
        const first = !o.n; o.n = (o.n || 0) + 1; o.lo = Math.min(o.lo, ch); o.hi = Math.max(o.hi, ch);
        for (const k of new Set([...o.g.keys(), ...g.keys()])) { const a = o.g.get(k) || (first ? null : [0, 0]), b = g.get(k) || [0, 0]; o.g.set(k, a ? [Math.min(a[0], b[0]), Math.max(a[1], b[1])] : b); }
        const t = +s.spawnTime; o.t.push(s.spawnTimeRandom || !(t > 0) ? 0 : t); if (s.spawnTrigger) o.trig = true;
        for (const l of list(s.spawnLocations)) { const n = String(L[l.name] || l.name || ''); if (/ /.test(n) || (/^[A-Z][a-z]+$/.test(n) && n !== 'Zone')) o.z.add(n.slice(0, 50)); }
      }
    }
  }
  return out;
}
function build(pvp, pve, en) {
  const L = (en && (en.data || en)) || {}, A = read(pvp, L), B = pve ? read(pve, L) : new Map();
  const mobs = { ...(((pve || {}).data || pve || {}).mobs || {}), ...((pvp.data || pvp).mobs || {}) }, used = new Set(), bosses = [];
  const rate = (o) => (o ? [o.lo, o.hi] : null);
  for (const id of new Set([...A.keys(), ...B.keys()])) {
    if (!mobs[id]) continue; used.add(id);
    const a = A.get(id) || new Map(), b = B.get(id) || new Map();
    const maps = [...new Set([...a.keys(), ...b.keys()])].map((n) => { const x = a.get(n), y = b.get(n), o = x || y, g = [...o.g].filter(([, r]) => r[1] > 0); g.forEach(([k]) => used.add(k));
      return { n, pvp: rate(x), pve: pve ? rate(y) : undefined, g: g.map(([k, r]) => [k, r[0], r[1]]), z: [...o.z].slice(0, 8), t: Math.min(...o.t), trig: o.trig, w: o.w }; })
      .sort((p, q) => Math.max(...(q.pvp || q.pve || [0])) - Math.max(...(p.pvp || p.pve || [0])) || p.n.localeCompare(q.n));
    bosses.push({ id, kind: /^boss|^follower(BigPipe|BirdEye)$/i.test(id) ? 'boss' : /^sectant/i.test(id) ? 'cult' : 'other', maps });
  }
  const outM = {}; for (const id of used) if (mobs[id]) outM[id] = mobOut(id, mobs[id], L);
  bosses.sort((x, y) => outM[x.id].n.localeCompare(outM[y.id].n));
  return { bosses, mobs: outM, pve: !!pve };
}
module.exports = { build };
