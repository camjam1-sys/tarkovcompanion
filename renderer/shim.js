/* Tarkov Buddi desktop: connects the board page to the squad's cloud database
   (the Lovable project's backend) and to this computer through window.squadNative.
   The board asks for its services with squad.use(name); this file answers. */
(() => {
  'use strict';
  const SUPABASE_URL = 'https://ttrzaojzxbbuihmvxytu.supabase.co'; // our own Supabase project (moved from Lovable Cloud on 2026-12-05)
  const SUPABASE_KEY = 'sb_publishable_V-X0r-W3oVSBXauGswXhOA_-IXYo6tK'; // publishable key: safe to ship in an app
  const N = window.squadNative || null;
  const MAPS = ['Customs', 'Ground Zero', 'The Lab', 'Streets of Tarkov', 'Woods', 'Shoreline', 'Lighthouse', 'Reserve', 'Factory', 'Interchange', 'Icebreaker', 'The Labyrinth', 'Terminal'];
  const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'map';
  const mapName = (s) => MAPS.find((m) => slug(m) === s) || s;
  const LS = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full */ } } };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'tsb-auth-2' } });
  let me = null, isAdmin = false, posMissing = false;
  let readyResolve; const ready = new Promise((r) => { readyResolve = r; });

  /* objective -> quest, for quest-wide "no marker needed" rows */
  const objQuest = new Map(), questObjs = new Map();
  Promise.all(['pvp', 'pve'].map((m) => fetch(`data/quests-${m}.json`).then((r) => r.json()).catch(() => null))).then((all) => {
    all.forEach((j) => (j && Array.isArray(j.tasks) ? j.tasks : []).forEach((t) => {
      const ids = (t.o || []).map((o) => String(o.id)); questObjs.set(t.id, ids); ids.forEach((id) => objQuest.set(id, t.id));
    }));
  });

  /* ---------- sign-in screen ---------- */
  function showLogin(msg) {
    let el = document.getElementById('tsbLogin');
    if (!el) {
      el = document.createElement('div'); el.id = 'tsbLogin';
      el.innerHTML = `<form class="lg-box" autocomplete="on"><h1>Tarkov <span>Buddi</span></h1>
        <p class="lg-sub">Sign in to see your squad's quests, map and positions.</p>
        <label>Email<input id="lgEmail" type="email" autocomplete="email" required></label>
        <label>Password<input id="lgPass" type="password" autocomplete="current-password" minlength="8" required></label>
        <label id="lgNameRow" hidden>In-game name<input id="lgName" maxlength="40" autocomplete="nickname"></label>
        <p id="lgMsg" class="lg-msg" role="status"></p>
        <div class="lg-row"><button class="btn pri" id="lgGo" type="submit">Sign in</button><button class="btn" id="lgSwap" type="button">Create an account</button></div>
        <p class="lg-sub">The first account made becomes the squad admin.</p></form>`;
      document.body.appendChild(el);
      let signup = false;
      const swap = () => { signup = !signup; el.querySelector('#lgNameRow').hidden = !signup; el.querySelector('#lgGo').textContent = signup ? 'Create account' : 'Sign in'; el.querySelector('#lgSwap').textContent = signup ? 'I have an account' : 'Create an account'; el.querySelector('#lgPass').autocomplete = signup ? 'new-password' : 'current-password'; };
      el.querySelector('#lgSwap').onclick = swap;
      el.querySelector('form').onsubmit = async (e) => {
        e.preventDefault();
        const email = el.querySelector('#lgEmail').value.trim(), password = el.querySelector('#lgPass').value, name = el.querySelector('#lgName').value.trim();
        const say = (t) => { el.querySelector('#lgMsg').textContent = t; };
        const go = el.querySelector('#lgGo'); go.disabled = true; say(signup ? 'Creating your account…' : 'Signing in…');
        try {
          if (signup) {
            const { data, error } = await sb.auth.signUp({ email, password, options: { data: { display_name: name } } });
            if (error) throw error;
            if (!data.session) { say('Account made. Check your email for a confirmation link, then sign in here.'); swap(); go.disabled = false; return; }
          } else {
            const { error } = await sb.auth.signInWithPassword({ email, password });
            if (error) throw error;
          }
        } catch (err) { say(err && err.message ? err.message : 'That did not work. Try again.'); go.disabled = false; return; }
        go.disabled = false;
      };
    }
    el.hidden = false;
    if (msg) el.querySelector('#lgMsg').textContent = msg;
  }
  function hideLogin() { const el = document.getElementById('tsbLogin'); if (el) el.hidden = true; }

  async function onSession(session) {
    if (!session) { showLogin(); return; }
    if (me && me !== session.user.id) { location.reload(); return; } // switched account
    if (me) return;
    me = session.user.id; hideLogin();
    try { const r = await sb.from('user_roles').select('role').eq('user_id', me); isAdmin = !!(r.data || []).some((x) => x.role === 'admin'); } catch { /* member */ }
    const setupLink = () => { const a = document.getElementById('navAdmin'); if (!a || a.hidden === !isAdmin) return; a.hidden = !isAdmin; if (/^#(admin|mapsetup|buildings|questdata)$/.test(location.hash)) window.dispatchEvent(new HashChangeEvent('hashchange')); };
    setupLink(); setTimeout(setupLink, 1500);
    addSignOut();
    readyResolve();
  }
  function addSignOut() {
    if (document.getElementById('tsbOut')) return;
    const b = document.createElement('button'); b.id = 'tsbOut'; b.className = 'btn sm'; b.textContent = 'Sign out'; b.style.marginLeft = '10px';
    b.onclick = async () => { await sb.auth.signOut(); localStorage.removeItem('tsb-me'); location.reload(); };
    const slot = document.querySelector('.me'); if (slot) { slot.appendChild(b); ['navSet', 'tsbVer', 'tsbExit'].forEach((id) => { const el = document.getElementById(id); if (el) slot.appendChild(el); }); } // version and Exit stay at the far right
  }
  /* updates: when a new version has downloaded, offer a restart next to the version */
  if (N && N.onUpdate) {
    const show = (d) => {
      // installing found an even newer version: the button says so while that one downloads, then the app restarts
      if (d && d.state === 'downloading') { const b0 = document.getElementById('tsbUpd'); if (b0) { b0.disabled = true; b0.textContent = 'Getting v' + String(d.version || '').replace(/[^\w.-]/g, '') + '…'; b0.title = 'A newer version came out: downloading it first, then the app restarts.'; } return; }
      if (!d || d.state !== 'ready') return; const put = () => { const slot = document.querySelector('.me'); if (!slot) return setTimeout(put, 500);
      let b = document.getElementById('tsbUpd'); if (!b) { b = document.createElement('button'); b.id = 'tsbUpd'; b.type = 'button'; b.className = 'btn sm pri'; b.onclick = () => { b.disabled = true; b.textContent = 'Checking for a newer version…'; N.updateInstall(); }; const v = document.getElementById('tsbVer'); slot.insertBefore(b, v || null); }
      b.textContent = 'Update to v' + String(d.version || '').replace(/[^\w.-]/g, '') + ': restart'; b.title = 'The new version has downloaded. Restart the app to install it.'; }; put(); };
    N.onUpdate(show); if (N.updateGet) N.updateGet().then(show).catch(() => {});
  }
  /* app version, top right */
  if (N && N.version) N.version().then((v) => {
    const put = () => { const slot = document.querySelector('.me'); if (!slot) return setTimeout(put, 300);
      let el = document.getElementById('tsbVer'); if (!el) { el = document.createElement('a'); el.id = 'tsbVer'; el.className = 'appver'; el.href = '#changes'; slot.appendChild(el); }
      el.textContent = 'v' + String(v).replace(/[^\w.-]/g, ''); el.title = 'Patch notes';
      if (N.quit && !document.getElementById('tsbExit')) { const x = document.createElement('button'); x.id = 'tsbExit'; x.className = 'btn sm appexit'; x.type = 'button'; x.textContent = 'Exit'; x.title = 'Close the app'; x.onclick = () => N.quit(); slot.appendChild(x); }
      else { const x = document.getElementById('tsbExit'); if (x) slot.appendChild(x); } };
    put();
  }).catch(() => {});
  sb.auth.onAuthStateChange((_ev, session) => { onSession(session); });
  sb.auth.getSession().then(({ data }) => onSession(data.session));

  /* ---------- tables, shaped the way the board expects ---------- */
  const fail = (r) => { if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code || 'error' }); return r.data || []; };
  const ts = (v) => (v ? Date.parse(v) || 0 : 0);
  const local = {}; // collections kept on this computer only (TarkovTracker pulls)
  const signed = {}, pending = new Map(); // map image links; picked files waiting to upload
  /* ---------- squads: your home squad, plus any you joined for a raid (4 hours). The board shows one at a time ---------- */
  let SQ = { at: 0, list: [], active: '' };
  async function squads(force) {
    if (!force && Date.now() - SQ.at < 60000) return SQ;
    let m = await sb.from('squad_members').select('squad_id,user_id,home,temp_until,active');
    if (m.error) m = await sb.from('squad_members').select('squad_id,user_id,home,temp_until'); // server before multi-squad
    if (m.error) { SQ = { at: Date.now(), list: [], active: '', off: true }; return SQ; } // server without squads: everyone is one squad
    const ids = [...new Set((m.data || []).map((r) => r.squad_id))], now = Date.now();
    const sq = ids.length ? fail(await sb.from('squads').select('id,name,code').in('id', ids)) : [];
    const live = (r) => r.home || (r.temp_until && Date.parse(r.temp_until) > now);
    const list = sq.map((q) => { const rows = (m.data || []).filter((r) => r.squad_id === q.id && live(r)); const mine = rows.find((r) => r.user_id === me);
      return { id: q.id, name: q.name, code: q.code, home: !!(mine && mine.home), on: !!(mine && mine.active), until: mine && !mine.home ? Date.parse(mine.temp_until) : 0, members: rows.map((r) => r.user_id), guests: rows.filter((r) => !r.home).map((r) => r.user_id) }; })
      .filter((q) => q.members.includes(me));
    const pick = LS.get('tsb-activesq'), temp = list.filter((q) => !q.home).sort((a, b) => b.until - a.until)[0], home = list.find((q) => q.home);
    const active = (list.find((q) => q.on) || list.find((q) => q.id === pick) || home || temp || {}).id || '';
    SQ = { at: Date.now(), list, active };
    return SQ;
  }
  // no squad, or a squad of one: other people's positions and lists can't exist, so skip the server
  const solo = async () => { const q = await squads(); if (q.off) return false; const a = q.list.find((x) => x.id === q.active); return !a || a.members.filter((u) => u !== me).length === 0; };
  const inActive = async () => { const q = await squads(); if (q.off) return null; const a = q.list.find((x) => x.id === q.active); return new Set(a ? a.members : [me]); };
  const TABLES = {
    squads: { every: 30000, async load() { const q = await squads(true); return q.list.map((x) => ({ id: x.id, data: { ...x, active: x.id === q.active } })); } },
    players: { every: 20000, async load() {
      const only = await inActive(), ids = only ? [...only].filter(Boolean) : null;
      let pq = sb.from('profiles').select('id,display_name,level,money,progress_reset_at,progress_log_since'), gq = sb.from('progress').select('user_id,completed_quests,completed_objectives,updated_at');
      if (ids) { pq = pq.in('id', ids); gq = gq.in('user_id', ids); }
      let [p, g] = await Promise.all([pq, gq]);
      if (p.error) { let q2 = sb.from('profiles').select('id,display_name,level,money'); if (ids) q2 = q2.in('id', ids); p = await q2; }
      const prog = new Map(fail(g).map((r) => [r.user_id, r]));
      return fail(p).filter((r) => !only || only.has(r.id)).map((r) => { const pr = prog.get(r.id) || {};
        return { id: r.id, data: { name: r.display_name === 'Operator' ? '' : r.display_name, lvl: r.level, done: pr.completed_quests || [], obj: pr.completed_objectives || [], at: ts(pr.updated_at), ...(r.money && isFinite(+r.money.rub) ? { money: r.money } : {}), ...(r.id === me ? { tt: LS.get('tsb-ttlink') || '', ...(r.progress_reset_at ? { resetAt: ts(r.progress_reset_at), logSince: ts(r.progress_log_since || r.progress_reset_at) } : {}) } : {}) } }; });
    } },
    marks: { every: 30000, async load() {
      return fail(await sb.from('marks').select('map,objective_id,quest_id,points,confirmed,created_by,updated_at')).map((r) => {
        const pts = (Array.isArray(r.points) ? r.points : []).filter((p) => p && isFinite(p.x) && isFinite(p.y)); const p0 = pts[0] || { x: 0, y: 0 };
        return { id: slug(r.map) + '--' + r.objective_id, data: { map: slug(r.map), obj: r.objective_id, task: r.quest_id, x: +p0.x, y: +p0.y, ...(p0.r != null ? { r: +p0.r } : {}), ...(pts.length > 1 ? { pts } : {}), ...(p0.gx != null ? { gx: +p0.gx, gz: +p0.gz } : {}), ...(p0.fl != null ? { fl: String(p0.fl) } : {}), by: r.created_by || '', confirmed: r.confirmed !== false, at: ts(r.updated_at) } };
      });
    } },
    plans: { every: 30000, async load() {
      // each player plans their own raid; squadmates' plans come along so the map can hint at them
      const q = await squads(), by = {}, at = (m) => (by[slug(m)] ||= { tasks: [], squad: [] });
      fail(await sb.from('plans').select(q.off ? 'map,quest_id,created_by' : 'map,quest_id,created_by,squad_id')).forEach((r) => { if (!q.off && q.active && r.squad_id !== q.active) return;
        if (r.created_by === me || !r.created_by) at(r.map).tasks.push(r.quest_id); else at(r.map).squad.push({ q: r.quest_id, by: r.created_by }); });
      return Object.entries(by).map(([id, data]) => ({ id, data }));
    } },
    skips: { every: 30000, async load() {
      const by = {}; fail(await sb.from('skips').select('map,quest_id,objective_id')).forEach((r) => {
        const s = (by[slug(r.map)] ||= new Set());
        if (r.objective_id) s.add(r.objective_id); else (questObjs.get(r.quest_id) || []).forEach((id) => s.add(id));
      });
      return Object.entries(by).map(([id, s]) => ({ id, data: { objs: [...s] } }));
    } },
    overrides: { every: 60000, async load() {
      return fail(await sb.from('overrides').select('quest_id,markers,cameras')).map((r) => ({ id: r.quest_id, data: { ...(r.markers != null ? { mk: r.markers } : {}), ...(r.cameras != null ? { cam: r.cameras } : {}) } }));
    } },
    // markers a squadmate dropped on the map for the squad (the squad being shown), from the last 6 hours
    pings: { every: 10000, async load() {
      const q = await squads(); if (q.off || !q.active) return [];
      const r = await sb.from('pings').select('id,map,x,z,y,fl,label,created_by,created_at').eq('squad_id', q.active).gt('created_at', new Date(Date.now() - 6 * 3600e3).toISOString()).order('created_at', { ascending: false }).limit(200);
      if (r.error) return [];
      return r.data.map((p) => ({ id: p.id, data: { map: p.map, x: +p.x, z: +p.z, y: p.y == null ? null : +p.y, fl: p.fl || '', label: p.label || '', by: p.created_by, at: ts(p.created_at) } }));
    } },
    // where airdrop crates actually came down, marked by players (everyone's, so the likely drop zones build up)
    airdrops: { every: 300000, async load() {
      return fail(await sb.from('airdrops').select('id,map,x,z,y,created_by,created_at').order('created_at', { ascending: false }).limit(2000)).map((r) => ({ id: r.id, data: { map: r.map, x: +r.x, z: +r.z, y: r.y == null ? null : +r.y, by: r.created_by, at: ts(r.created_at) } }));
    } },
    pins: { every: 20000, async load() {
      return fail(await sb.from('notes').select('id,map,x,y,text,created_by,created_at')).map((r) => ({ id: r.id, data: { map: r.map, x: r.x, y: r.y, note: r.text, by: r.created_by || '', at: ts(r.created_at) } }));
    } },
    positions: { every: 5000, async load() {
      if (await solo()) return local.myPos && me ? [{ id: me, data: local.myPos }] : [];
      const r = await sb.from('positions').select('user_id,map,x,y,z,fx,fz,name,updated_at,seen_by');
      if (r.error) { posMissing = true; return local.myPos && me ? [{ id: me, data: local.myPos }] : []; } // server not updated yet: keep your own dot
      posMissing = false;const only = await inActive();
      return r.data.filter((p) => !only || only.has(p.user_id)).map((p) => ({ id: p.user_id, data: { map: p.map, x: p.x, y: p.y, z: p.z, fx: p.fx, fz: p.fz, name: p.name, at: ts(p.updated_at), seenBy: p.seen_by || '' } }));
    } },
    exlists: { every: 15000, async load() {
      if (await solo()) return local.myEx && me ? [{ id: me, data: local.myEx }] : [];
      const r = await sb.from('extract_lists').select('user_id,map,raid,exits,transits,name,updated_at');
      if (r.error) return local.myEx && me ? [{ id: me, data: local.myEx }] : []; // squad server not updated yet: keep your own list
      const only = await inActive();
      return r.data.filter((p) => !only || only.has(p.user_id)).map((p) => ({ id: p.user_id, data: { map: p.map, raid: p.raid, exits: p.exits || [], transits: p.transits || [], name: p.name, at: ts(p.updated_at) } }));
    } },
    tt: { every: 0, async load() { return Object.entries(local.tt || {}).map(([id, data]) => ({ id, data })); } },
    mapimg: { every: 300000, async load() { // newest image in maps/<slug>/ for each map
      const out = [];
      const extra = Array.isArray(window.squadExtraMaps) ? window.squadExtraMaps.filter((x) => /^[a-z0-9-]{2,60}$/.test(x)) : []; // floor pictures and maps added later
      const names = [...new Set([...MAPS, ...extra])];
      const all = await sb.rpc('latest_map_images');
      if (!all.error && Array.isArray(all.data)) {
        const by = new Map(all.data.map((r) => [r.folder, r])), want = names.map((name) => [name, by.get(slug(name))]).filter(([, r]) => r);
        const need = want.map(([, r]) => r.folder + '/' + r.name).filter((p) => !signed[p]);
        if (need.length) { const u = await sb.storage.from('maps').createSignedUrls(need, 7 * 86400); (u.data || []).forEach((x) => { if (x && x.signedUrl && x.path) signed[x.path] = x.signedUrl; }); }
        await Promise.all(need.filter((p) => !signed[p]).map(async (p) => { const u = await sb.storage.from('maps').createSignedUrl(p, 7 * 86400); if (!u.error && u.data) signed[p] = u.data.signedUrl; }));
        want.forEach(([name, r]) => { const path = r.folder + '/' + r.name; if (!signed[path]) return; const fromName = /^\d{13}\./.test(r.name) ? +r.name.slice(0, 13) : 0;
          out.push({ id: r.folder, data: { id: path, url: signed[path], map: name, at: fromName || ts(r.created_at) } }); });
        return out;
      }
      await Promise.all(names.map(async (name) => { // older server without latest_map_images: list each folder
        const s = slug(name);
        const r = await sb.storage.from('maps').list(s, { limit: 1, sortBy: { column: 'name', order: 'desc' } });
        const f = r.data && r.data.find((x) => x && x.name && !x.name.startsWith('.'));
        if (!f) return;
        const path = s + '/' + f.name;
        if (!signed[path]) { const u = await sb.storage.from('maps').createSignedUrl(path, 7 * 86400); if (u.error || !u.data) return; signed[path] = u.data.signedUrl; }
        // upload time from the file name (<ms>.png), which survives copies and server moves; the server's date only as a fallback
        const fromName = /^\d{13}\./.test(f.name) ? +f.name.slice(0, 13) : 0;
        out.push({ id: s, data: { id: path, url: signed[path], map: name, at: fromName || ts(f.created_at) } });
      }));
      return out;
    } },
  };

  async function write(c, id, d, op) {
    await ready;
    const now = new Date().toISOString();
    switch (c) {
      case 'players': {
        if (id !== me) throw Object.assign(new Error('not yours'), { code: 'permission_denied' });
        const prof = { level: Math.max(1, Math.min(79, Math.round(+d.lvl || 1))), updated_at: now };
        if (d.name) prof.display_name = String(d.name).slice(0, 40);
        if (d.money && isFinite(+d.money.rub)) prof.money = { rub: Math.max(0, Math.round(+d.money.rub)), eur: Math.max(0, Math.round(+d.money.eur || 0)), usd: Math.max(0, Math.round(+d.money.usd || 0)), at: +d.money.at || Date.now() };
        fail(await sb.from('profiles').update(prof).eq('id', me));
        fail(await sb.from('progress').upsert({ user_id: me, completed_quests: d.done || [], completed_objectives: d.obj || [], updated_at: new Date(+d.at || Date.now()).toISOString() }));
        LS.set('tsb-ttlink', String(d.tt || ''));
        break;
      }
      case 'marks': {
        const i = id.indexOf('--'); const map = mapName(id.slice(0, i)), obj = id.slice(i + 2);
        if (op === 'delete') { fail(await sb.from('marks').delete().eq('map', map).eq('objective_id', obj)); break; }
        const src = Array.isArray(d.pts) && d.pts.length ? d.pts : [{ x: d.x, y: d.y, ...(d.r != null ? { r: d.r } : {}) }];
        const points = src.map((p) => ({ x: +p.x, y: +p.y, ...(p.r != null ? { r: +p.r } : (d.r != null ? { r: +d.r } : {})), ...(d.gx != null && src.length === 1 ? { gx: +d.gx, gz: +d.gz } : {}), ...(p.fl != null ? { fl: String(p.fl) } : (d.fl != null ? { fl: String(d.fl) } : {})) }));
        fail(await sb.from('marks').upsert({ map, objective_id: obj, quest_id: d.task || objQuest.get(obj) || '', points, confirmed: d.confirmed !== false, created_by: me, updated_at: now }, { onConflict: 'map,objective_id' }));
        break;
      }
      case 'plans': {
        const map = mapName(id), want = new Set((d && d.tasks) || []);
        const sq = await squads(), sid = !sq.off && sq.active ? sq.active : null, scope = (qr) => (sid ? qr.eq('squad_id', sid) : qr).eq('created_by', me);
        const cur = new Set(fail(await scope(sb.from('plans').select('quest_id').eq('map', map))).map((r) => r.quest_id));
        const gone = [...cur].filter((q) => !want.has(q)), add = [...want].filter((q) => !cur.has(q));
        if (gone.length) fail(await scope(sb.from('plans').delete().eq('map', map).in('quest_id', gone)));
        if (add.length) fail(await sb.from('plans').insert(add.map((q) => ({ map, quest_id: q, created_by: me, ...(sid ? { squad_id: sid } : {}) }))));
        break;
      }
      case 'skips': {
        const map = mapName(id), want = new Set((d && d.objs) || []);
        const rows = fail(await sb.from('skips').select('id,quest_id,objective_id').eq('map', map));
        const have = new Set(), del = [], add = [];
        rows.forEach((r) => {
          if (r.objective_id) { if (want.has(r.objective_id)) have.add(r.objective_id); else del.push(r.id); return; }
          const objs = questObjs.get(r.quest_id) || [];
          if (objs.every((o) => want.has(o))) objs.forEach((o) => have.add(o));
          else { del.push(r.id); objs.filter((o) => want.has(o)).forEach((o) => add.push(o)); }
        });
        want.forEach((o) => { if (!have.has(o) && !add.includes(o)) add.push(o); });
        if (del.length) fail(await sb.from('skips').delete().in('id', del));
        if (add.length) fail(await sb.from('skips').insert(add.map((o) => ({ map, quest_id: objQuest.get(o) || '', objective_id: o, created_by: me }))));
        break;
      }
      case 'overrides':
        fail(await sb.from('overrides').upsert({ quest_id: id, markers: d.mk != null ? +d.mk : null, cameras: d.cam != null ? +d.cam : null, updated_by: me, updated_at: now }));
        break;
      case 'pings': {
        if (op === 'delete') { fail(await sb.from('pings').delete().eq('id', id).eq('created_by', me)); break; }
        const q = await squads(); if (q.off || !q.active) throw Object.assign(new Error('no squad'), { code: 'join a squad first' });
        fail(await sb.from('pings').insert({ squad_id: q.active, map: String(d.map || '').slice(0, 40), x: +d.x || 0, z: +d.z || 0, y: d.y == null ? null : +d.y, fl: String(d.fl || '').slice(0, 40), label: String(d.label || '').slice(0, 60), created_by: me }));
        break;
      }
      case 'airdrops':
        if (op === 'delete') fail(await sb.from('airdrops').delete().eq('id', id));
        else fail(await sb.from('airdrops').insert({ map: String(d.map || '').slice(0, 40), x: +d.x || 0, z: +d.z || 0, y: d.y == null ? null : +d.y, created_by: me }));
        refresh(c); break;
      case 'pins':
        if (op === 'delete') fail(await sb.from('notes').delete().eq('id', id));
        else fail(await sb.from('notes').insert({ map: d.map, x: +d.x, y: +d.y, text: String(d.note || 'Note').slice(0, 120), created_by: me }));
        break;
      case 'positions': {
        // a squadmate you're spectating after you died: their position comes from your screenshot
        if (id !== me && d.spectated) { const r = await sb.rpc('set_spectated_position', { p_user: id, p_map: d.map || '', p_x: +d.x || 0, p_y: +d.y || 0, p_z: +d.z || 0, p_fx: +d.fx || 0, p_fz: +d.fz || 0 }); if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code || 'error' }); refresh(c); break; }
        if (id !== me) throw Object.assign(new Error('not yours'), { code: 'permission_denied' });
        const r = await sb.from('positions').upsert({ user_id: me, map: d.map || '', x: +d.x || 0, y: +d.y || 0, z: +d.z || 0, fx: +d.fx || 0, fz: +d.fz || 0, name: String(d.name || '').slice(0, 40), updated_at: new Date(+d.at || 0).toISOString(), seen_by: null });
        if (r.error) {
          if (!posMissing) throw Object.assign(new Error(r.error.message), { code: r.error.code || 'error' });
          local.myPos = { map: d.map || '', x: +d.x || 0, y: +d.y || 0, z: +d.z || 0, fx: +d.fx || 0, fz: +d.fz || 0, name: String(d.name || ''), at: +d.at || 0 };
          refresh(c);
          throw Object.assign(new Error('positions table missing'), { code: 'only you can see it until the squad server update' });
        }
        break;
      }
      case 'exlists': {
        if (id !== me) throw Object.assign(new Error('not yours'), { code: 'permission_denied' });
        local.myEx = { map: d.map || '', raid: d.raid || '', exits: d.exits || [], transits: d.transits || [], name: d.name || '', at: +d.at || 0 };
        const r = await sb.from('extract_lists').upsert({ user_id: me, map: d.map || '', raid: String(d.raid || '').slice(0, 40), exits: (d.exits || []).slice(0, 20), transits: (d.transits || []).slice(0, 10), name: String(d.name || '').slice(0, 40), updated_at: new Date(+d.at || 0).toISOString() });
        if (r.error) { refresh(c); throw Object.assign(new Error('extract_lists table missing'), { code: 'only you can see it until the squad server update' }); }
        break;
      }
      case 'tt': local.tt = { ...(local.tt || {}), [id]: d }; break;
      case 'mapimg': {
        // admins: remove the picture in use (the newest in maps/<key>/); the one before it, or the built-in one, comes back
        if (op === 'delete') {
          const r = await sb.storage.from('maps').list(id, { limit: 1, sortBy: { column: 'name', order: 'desc' } });
          const f = r.data && r.data.find((x) => x && x.name && !x.name.startsWith('.'));
          if (f) { const del = await sb.storage.from('maps').remove([id + '/' + f.name]); if (del.error) throw del.error; delete signed[id + '/' + f.name]; }
          break;
        }
        const blob = pending.get(d && d.id); if (!blob) throw Object.assign(new Error('no file'), { code: 'pick the file again' });
        if (!/^image\//.test(blob.type)) throw Object.assign(new Error('not an image'), { code: 'that file is not an image' });
        if (blob.size > 20 * 1024 * 1024) throw Object.assign(new Error('too big'), { code: 'images must be under 20 MB' });
        const ext = ({ 'image/png': 'png', 'image/webp': 'webp', 'image/jpeg': 'jpg' })[blob.type] || 'jpg';
        const up = sb.storage.from('maps').upload(`${id}/${Date.now()}.${ext}`, blob, { contentType: blob.type, upsert: false });
        const timeout = new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('the squad server did not answer within 90 seconds'), { code: 'timeout' })), 90000));
        const res = await Promise.race([up, timeout]);
        if (res.error) throw Object.assign(new Error('storage: ' + (res.error.message || res.error.error || 'refused')), { code: res.error.statusCode || res.error.status || 'storage' });
        pending.delete(d.id);
        break;
      }
      default: throw Object.assign(new Error('Not available in the desktop app'), { code: 'not available here' });
    }
    refresh(c);
  }

  /* ---------- the board's database interface ---------- */
  const subs = {};
  const snapOf = (docs) => ({ docs: docs.map((x) => ({ id: x.id, exists: true, data: () => x.data })), metadata: { fromCache: false } });
  async function refresh(c) {
    const t = TABLES[c], s = subs[c]; if (!t || !s) return;
    s.lastAt = Date.now();
    try { s.docs = await t.load(); s.ok = true; } catch (e) { if (!s.ok) s.cbs.forEach(([, err]) => err && err(e)); return; }
    // nothing changed since last time: don't make the page redraw for it
    let sig = ''; try { sig = JSON.stringify(s.docs); } catch (e) { sig = String(Math.random()); }
    if (sig === s.sig) return; s.sig = sig; s.changedAt = Date.now();
    const snap = snapOf(s.docs);
    s.cbs.forEach(([cb]) => { try { cb(snap); } catch (e) { console.error(e); } });
  }
  /* how often to ask the server: full speed while you look at the app, a third of that while it sits in the background, and
     a quarter of that again once a table hasn't changed for 5 minutes (not for squadmates' positions, pings and extracts in
     the 15 minutes after a raid loads or an in-raid screenshot). Never slower than every 5 minutes, or 3x a table's own pace. */
  const RAIDISH = new Set(['positions', 'pings', 'exlists', 'players']);
  let wakeUntil = 0;
  function pace(c, s) {
    const every = TABLES[c].every, raid = Date.now() < wakeUntil && RAIDISH.has(c);
    let f = 1; if (document.hidden || !document.hasFocus()) f *= 3; if (!raid && Date.now() - (s.changedAt || 0) > 300000) f *= 4;
    return Math.max(1, Math.min(f, Math.max(3, 300000 / every)));
  }
  window.tsbWake = () => { const was = Date.now() < wakeUntil; wakeUntil = Date.now() + 15 * 60000; if (!was) RAIDISH.forEach((c) => { if (subs[c]) refresh(c); }); };
  // coming back to the app: bring anything that was slowed down up to date
  window.addEventListener('focus', () => { Object.keys(subs).forEach((c) => { const t = TABLES[c], s = subs[c]; if (t && t.every && s.timer && Date.now() - (s.lastAt || 0) > t.every) refresh(c); }); });
  function collection(c) {
    return {
      onSnapshot(cb, err) {
        const s = (subs[c] ||= { cbs: [], docs: null, ok: false, timer: null });
        s.cbs.push([cb, err]);
        if (!s.timer) { ready.then(() => { refresh(c); const every = TABLES[c] && TABLES[c].every; if (every) s.timer = setInterval(() => { if (Date.now() - (s.lastAt || 0) >= every * pace(c, s) - 250) refresh(c); }, every); }); }
        else if (s.docs) { try { cb(snapOf(s.docs)); } catch (e) { console.error(e); } } // a new listener gets what's already loaded
        return () => { s.cbs = s.cbs.filter((x) => x[0] !== cb); };
      },
      doc: (id) => docRef(c, String(id)),
      add: (d) => write(c, null, d, 'add'),
    };
  }
  function docRef(c, id) {
    if (id.includes('/')) { const [cc, ...rest] = id.split('/'); return docRef(cc, rest.join('/')); }
    return {
      set: (d) => write(c, id, d, 'set'),
      delete: () => write(c, id, null, 'delete'),
      async get() { const s = subs[c]; const x = s && s.docs && s.docs.find((y) => y.id === id); return { exists: !!x, data: () => (x ? x.data : null) }; },
      onSnapshot(cb) { setTimeout(() => cb({ exists: false, data: () => null }), 0); return () => {}; }, // shared quest imports: built-in data is used
    };
  }
  const db = { collection, doc: (path) => { const [c, ...rest] = String(path).split('/'); return docRef(c, rest.join('/')); } };
  const user = {
    id: async () => { await ready; return me; },
    /* a stash scan that came out wrong: the screenshot (as read) goes to a private folder, the rest to scan_reports */
    async report(r) {
      await ready; let image_path = '';
      if (r.image && /^data:image\/(jpeg|png);base64,/.test(r.image)) {
        const m = r.image.match(/^data:(image\/\w+);base64,(.*)$/), bin = atob(m[2]), u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const blob = new Blob([u8], { type: m[1] });
        image_path = `${me}/${Date.now()}.${blob.type === 'image/png' ? 'png' : 'jpg'}`;
        const up = await sb.storage.from('scan-reports').upload(image_path, blob, { contentType: blob.type, upsert: false });
        if (up.error) image_path = '';
      }
      const res = await sb.from('scan_reports').insert({ note: String(r.note || '').slice(0, 2000), file: String(r.file || '').slice(0, 300), app_version: String(r.version || '').slice(0, 40), image_path, data: r.data || {} }).select('id').single();
      if (res.error) throw new Error(res.error.message || 'could not save the report');
      return res.data.id;
    },
    /* a quest reset after a prestige: keeps a copy of what's cleared, then marks the reset on your profile so your
       other devices clear too, and the app reads game logs again only from `since` */
    async resetProgress(done, obj, since) {
      fail(await sb.from('progress_backups').insert({ user_id: me, completed_quests: done || [], completed_objectives: obj || [] }));
      fail(await sb.from('profiles').update({ progress_reset_at: new Date().toISOString(), progress_log_since: new Date(since).toISOString() }).eq('id', me));
      fail(await sb.from('progress').upsert({ user_id: me, completed_quests: [], completed_objectives: [], updated_at: new Date().toISOString() }));
    },
    /* squads: you can be in several; one is active (your position, quests and extracts go only to that one).
       Create one, join one by its code, leave, rename, pick the active one */
    squad: {
      async run(fn, args) { await ready; const r = await sb.rpc(fn, args); if (r.error) throw new Error(r.error.message || 'That did not work'); await squads(true); await Promise.all(['squads', 'players', 'positions', 'exlists', 'plans'].map(refresh)); return r.data; },
      create(name) { return this.run('create_squad', { p_name: String(name || '').slice(0, 40) }); },
      join(code) { return this.run('join_squad', { p_code: String(code || '').trim().toUpperCase(), p_temp: false }); },
      leave(id) { if (LS.get('tsb-activesq') === id) LS.set('tsb-activesq', ''); return this.run('leave_squad', { p_squad: id }); },
      rename(id, name) { return this.run('rename_squad', { p_squad: id, p_name: String(name || '').slice(0, 40) }); },
      async show(id) { LS.set('tsb-activesq', id || ''); await this.run('set_active_squad', { p_squad: id }); await refresh('pings'); },
    },
    async profiles(ids) { const r = await sb.from('profiles').select('id,display_name').in('id', ids); const o = {}; (r.data || []).forEach((p) => { o[p.id] = { name: p.display_name === 'Operator' ? '' : p.display_name }; }); return o; },
  };

  /* ---------- this computer, in the shape the board's desktop code uses ---------- */
  const ALL = { 'full-access': 'granted', overlay: 'granted', shortcuts: 'granted', notifications: 'granted', 'menu-bar': 'unavailable' };
  const desktop = N && {
    install: { state: async () => 'installed' },
    permissions: { state: async (n) => (n ? ALL[n] : { ...ALL }), request: async () => ({ ...ALL }), manage: async () => {} },
    fs: { readdir: (p) => N.readdir(p), stat: (p) => N.stat(p), exists: (p) => N.exists(p), readFile: (p) => N.readText(p), readFrom: N.readFrom ? (p, from) => N.readFrom(p, from) : null },
    os: { platform: async () => N.platform },
    childProcess: {
      async exec(cmd, opt) {
        if (/^reg query /.test(cmd)) return { stdout: await N.installReg(), stderr: '', code: 0, signal: null, truncated: false };
        const m = /^curl .*"(https:\/\/[^"\s]+)"$/.exec(cmd);
        if (m) { const tok = /Authorization: Bearer (\S+)/.exec((opt && opt.input) || ''); return { stdout: await N.ttFetch(m[1], tok ? tok[1] : ''), stderr: '', code: 0, signal: null, truncated: false }; }
        throw new Error('ENOSYS: commands are not available');
      },
    },
    window: {
      async getOptions() { const ov = await N.isOverlay(); const o = ov ? { frame: false, alwaysOnTop: true, minWidth: 300, minHeight: 240 } : { minWidth: 640, minHeight: 480 }; return { options: o, applied: o }; },
      async setOptions(o) { const changed = await N.setOverlay(o.frame === false); return { applied: 'now', reloading: changed, options: o }; },
      place: (p) => N.place(p), show: () => N.show(), hide: () => N.hide(),
    },
    globalShortcut: { register: (acc) => N.registerHotkey(acc), unregister: async () => {}, unregisterAll: async () => {} },
    notification: { show: ({ body }) => N.notify(body) },
    app: { dock: { setIcon: async (d) => ({ written: !!(await N.setIcon(d)) }) } },
  };

  const assets = { async upload(blob) { const id = 'pending-' + Date.now().toString(36); pending.set(id, blob); return { id }; } };
  const services = { db: () => ready.then(() => db), user: () => ready.then(() => user), desktop: () => desktop, assets: () => ready.then(() => (isAdmin ? assets : null)) };
  window.squad = { use: (name) => Promise.resolve(services[name] ? services[name]() : null) };
})();
