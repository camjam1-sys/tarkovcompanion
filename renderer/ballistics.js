/* Ammo vs armor: penetration chance, damage per hit and shots to kill.
   An estimate built on the community-documented EFT formulas (Escape from Tarkov wiki, Ballistics):
   - armor resistance from class and durability %:  R = 10·class · (121 − 5000 / (45 + 2·D%)) / 100
   - penetration chance:  0 if R ≥ pen + 15;  0.4·(R − pen − 15)² % if R ≥ pen;  else 100 + pen / (0.9·R − pen) %
   - armor durability lost per hit: pen · armorDamage% · destructibility (penetrating hits a bit less)
   Two parts are rough: damage left after penetrating (60–100 %, more when penetration was easy) and blunt damage
   (a share of the bullet's damage). Ricochets, distance and fragmentation are left out. */
(function (root) {
  const HP = { head: 35, thorax: 85, stomach: 70, larm: 60, rarm: 60, lleg: 65, rleg: 65 };
  const SPILL = { larm: 0.7, rarm: 0.7, lleg: 1, rleg: 1, stomach: 1.5 }; // damage to a destroyed limb spreads to the rest
  const ARMOR = { 1: 20, 2: 35, 3: 45, 4: 50, 5: 60, 6: 75 }; // typical max durability points for a plate of each class
  const DESTRUCT = 0.5, BLUNT = 0.2;

  const resist = (cls, dPct) => cls * 10 * (121 - 5000 / (45 + 2 * Math.max(0, Math.min(100, dPct)))) / 100;
  function penChance(pen, cls, dPct) {
    if (!cls) return 1;
    const R = resist(cls, dPct);
    if (R >= pen + 15) return 0;
    if (R >= pen) return Math.max(0, Math.min(1, 0.4 * (R - pen - 15) ** 2 / 100));
    return Math.max(0, Math.min(1, (100 + pen / (0.9 * R - pen)) / 100));
  }
  const penFactor = (p) => 0.6 + 0.4 * p; // damage kept after going through armor
  // blunt damage when the armor stops it: less the further the round is from getting through
  const blunt = (a, cls, dPct) => a.dmg * BLUNT * Math.max(0.2, Math.min(1, 1 - 0.03 * (resist(cls, dPct) - a.pen)));
  // expected damage of one projectile on a part with armor of class cls at durability dPct
  function hitDamage(a, cls, dPct) {
    if (!cls) return a.dmg;
    const p = penChance(a.pen, cls, dPct);
    return p * a.dmg * penFactor(p) + (1 - p) * blunt(a, cls, dPct);
  }

  // one simulated fight: hits always land on `part`; armor (class cls, max points) wears down
  function simulate(a, part, cls, dPct, rnd) {
    const hp = { ...HP }, dead = () => hp.head <= 0 || hp.thorax <= 0;
    const maxDur = ARMOR[cls] || 0; let dur = maxDur * (dPct / 100);
    for (let shot = 1; shot <= 60; shot++) {
      for (let k = 0; k < (a.pc || 1); k++) {
        let dmg = a.dmg;
        if (cls && dur > 0) {
          const pct = (dur / maxDur) * 100, p = penChance(a.pen, cls, pct), pens = rnd() < p, bl = blunt(a, cls, pct);
          dur = Math.max(0, dur - Math.max(1, a.pen * (a.ad / 100) * DESTRUCT * (pens ? 0.88 : 1)));
          dmg = pens ? a.dmg * penFactor(p) : bl;
        }
        apply(hp, part, dmg);
        if (dead()) return shot;
      }
    }
    return 61;
  }
  function apply(hp, part, dmg) {
    if (hp[part] > 0) { hp[part] -= dmg; if (hp[part] >= 0) return; dmg = -hp[part]; hp[part] = 0; if (part === 'head' || part === 'thorax') return; dmg *= SPILL[part] || 1; }
    else dmg *= SPILL[part] || 1;
    const alive = Object.keys(hp).filter((k) => hp[k] > 0);
    alive.forEach((k) => { hp[k] -= dmg / alive.length; });
  }
  // shots to kill: the median of many simulated fights (exact when no armor is involved)
  function shotsToKill(a, part, cls = 0, dPct = 100, runs = 400) {
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    if (!cls) return simulate(a, part, 0, 100, rnd);
    const r = []; for (let i = 0; i < runs; i++) r.push(simulate(a, part, cls, dPct, rnd));
    r.sort((x, y) => x - y); return r[Math.floor(r.length / 2)];
  }
  // how many hits it takes to get the first penetration through fresh armor of class cls (median)
  function shotsToPen(a, cls, runs = 300) {
    let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const maxDur = ARMOR[cls] || 1, r = [];
    for (let i = 0; i < runs; i++) {
      let dur = maxDur, n = 0;
      for (; n < 40;) { n++; const p = penChance(a.pen, cls, (dur / maxDur) * 100); if (rnd() < p) break; dur = Math.max(0, dur - Math.max(1, a.pen * (a.ad / 100) * DESTRUCT)); }
      r.push(n);
    }
    r.sort((x, y) => x - y); return r[Math.floor(r.length / 2)];
  }
  // tier 0–6 against a class, like the community ammo charts: 6 = goes through on the first hit
  function tier(a, cls) {
    const n = shotsToPen(a, cls);
    return n <= 1 ? 6 : n <= 2 ? 5 : n <= 3 ? 4 : n <= 5 ? 3 : n <= 8 ? 2 : n <= 12 ? 1 : 0;
  }
  function caliberLabel(list) { // "5.56x45mm M855A1" -> "5.56x45mm"
    const c = {}; list.forEach((a) => { const m = /^([^\s]+(?:\s(?:ACP|PARA|Luger|NATO|Mag|SP|R|TKM|Nagant))?)/.exec(a.n || ''); const k = m ? m[1] : a.cal; c[k] = (c[k] || 0) + 1; });
    return Object.entries(c).sort((x, y) => y[1] - x[1])[0][0];
  }
  root.Ballistics = { HP, ARMOR, resist, penChance, hitDamage, shotsToKill, shotsToPen, tier, caliberLabel };
})(typeof window !== 'undefined' ? window : module.exports);
