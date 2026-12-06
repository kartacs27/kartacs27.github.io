// =====================================================================
// Fűtés-felmérés – egyoldalas alkalmazás (Supabase vagy bemutató mód)
// =====================================================================

const CFG = window.FUTES_CONFIG || {};
const params = new URLSearchParams(location.search);
const DEMO = !CFG.supabaseAnonKey || params.has('demo');

// ---------------------------------------------------------------------
// Alapadatok
// ---------------------------------------------------------------------
const ORI = {
  S: { key: 'S', name: 'Déli', street: 'Hungária felé', slug: 'deli', arrow: 180 },
  E: { key: 'E', name: 'Keleti', street: 'Lehel utca felé', slug: 'keleti', arrow: 90 },
  W: { key: 'W', name: 'Nyugati', street: 'Csata utca felé', slug: 'nyugati', arrow: 270 },
  N: { key: 'N', name: 'Északi', street: 'Kartács utca felé', slug: 'eszaki', arrow: 0 },
};
const ORI_ORDER = ['S', 'E', 'W', 'N'];
const oriBySlug = Object.fromEntries(Object.values(ORI).map(o => [o.slug, o]));
const MAX_ROOMS = 4;
// A helyiségek neve a sorrendből adódik: 1. = Nappali, utána 1., 2., 3. szoba.
const roomName = pos => (pos === 1 ? 'Nappali' : `${pos - 1}. szoba`);

// ---------------------------------------------------------------------
// Segédfüggvények
// ---------------------------------------------------------------------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf1 = new Intl.NumberFormat('hu-HU', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat('hu-HU', { maximumFractionDigits: 0 });
const fmt = v => (v == null || Number.isNaN(v) ? '–' : nf1.format(v));
const fmtD = v => {
  if (v == null || Number.isNaN(v)) return '–';
  const r = Math.round(v * 10) / 10;
  return (r > 0 ? '+' : r < 0 ? '−' : '±') + nf1.format(Math.abs(r));
};
const round1 = v => Math.round(v * 10) / 10;
const avg = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const parseNum = s => {
  if (s == null) return NaN;
  const t = String(s).trim().replace(',', '.').replace('−', '-');
  return t === '' ? NaN : Number(t);
};

function deltaLevel(d) {
  if (d == null || Number.isNaN(d)) return 'na';
  if (Math.abs(d) <= 0.5) return 'ok';
  if (d <= -1.5) return 'cold2';
  if (d < 0) return 'cold1';
  if (d >= 1.5) return 'hot2';
  return 'hot1';
}
function deltaSentence(d) {
  if (d == null || Number.isNaN(d)) return '';
  const r = round1(d);
  if (r === 0) return 'pontosan a beállított érték';
  return `${nf1.format(Math.abs(r))} °C-kal ${r < 0 ? 'hidegebb' : 'melegebb'} a beállítottnál`;
}
const pill = (d, extra = '') => `<span class="pill lvl-${deltaLevel(d)} ${extra}">${fmtD(d)} °C</span>`;

const dtFmt = new Intl.DateTimeFormat('hu-HU', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Budapest' });
const fmtDateTime = iso => dtFmt.format(new Date(iso));
const toLocalInput = d => {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

const normalizeAptNo = s => String(s || '').trim().replace(/\s+/g, ' ').toUpperCase();
const aptEmail = no =>
  'lakas-' + normalizeAptNo(no).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') + '@' + (CFG.emailDomain || 'lakok.futes-felmeres.hu');
// Lakásszám: emelet + kétjegyű ajtószám, pl. 504 = 5. emelet, 04-es ajtó (földszint: 1–99).
const validAptNo = no => /^[0-9]{1,4}$/.test(normalizeAptNo(no));
const aptFloor = no => (/^[0-9]{1,4}$/.test(no) ? Math.floor(Number(no) / 100) : null);
const aptDoor = no => (/^[0-9]{1,4}$/.test(no) ? String(Number(no) % 100).padStart(2, '0') : null);
const floorLabel = f => (f == null ? '–' : f === 0 ? 'Földszint' : `${f}. emelet`);
const aptDescr = no => { const f = aptFloor(no); return f == null ? '' : `${floorLabel(f)}, ajtó: ${aptDoor(no)}`; };

const aptDelta = a => avg(a.rooms.map(r => r.delta));
const roomBucket = a => Math.min(a.rooms.length, MAX_ROOMS);
const bucketLabel = b => `${b} szobás`;

function statsFor(apts) {
  const rooms = apts.flatMap(a => a.rooms);
  const d = rooms.map(r => r.delta);
  return {
    apts: apts.length,
    rooms: rooms.length,
    set: avg(rooms.map(r => r.set_temp)),
    actual: avg(rooms.map(r => r.actual_temp)),
    delta: avg(d),
    min: d.length ? Math.min(...d) : null,
    max: d.length ? Math.max(...d) : null,
    coldShare: rooms.length ? rooms.filter(r => r.delta < -1).length / rooms.length : null,
  };
}

function normalizeApt(a) {
  const rooms = (a.rooms || [])
    .map(r => ({
      position: Number(r.position),
      label: roomName(Number(r.position)),
      set_temp: Number(r.set_temp),
      actual_temp: Number(r.actual_temp),
      delta: r.delta != null ? Number(r.delta) : round1(Number(r.actual_temp) - Number(r.set_temp)),
      feeling: r.feeling == null || r.feeling === '' ? null : Number(r.feeling),
    }))
    .sort((x, y) => x.position - y.position);
  const f = aptFloor(a.apartment_no);
  return { ...a, floor: f != null ? f : a.floor == null ? null : Number(a.floor), rooms };
}

// ---------------------------------------------------------------------
// Backend: Supabase
// ---------------------------------------------------------------------
function translateError(e) {
  const m = (e && (e.message || e.error_description || e.error)) || String(e);
  if (/invalid login credentials/i.test(m)) return 'Hibás lakásszám vagy jelszó.';
  if (/already registered|already been registered|user_already_exists/i.test(m))
    return 'Ez a lakás már regisztrált. Ha a tiéd, használd az „Elfelejtett jelszó” funkciót.';
  if (/password should be at least|weak.?password/i.test(m)) return 'A jelszó túl rövid vagy túl gyenge (legalább 6 karakter).';
  if (/email.*invalid|invalid.*email/i.test(m)) return 'Ezt a lakásszámot nem lehet használni. Csak betűt, számot, „/” és „-” jelet írj.';
  if (/rate limit|too many/i.test(m)) return 'Túl sok próbálkozás. Várj egy kicsit, és próbáld újra.';
  if (/failed to fetch|network/i.test(m)) return 'Nem sikerült kapcsolódni a szerverhez. Ellenőrizd az internetkapcsolatot.';
  return m;
}

async function supabaseBackend() {
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.57.4/+esm');
  const sb = createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true } });
  const wrap = async fn => {
    try { return await fn(); } catch (e) { throw new Error(translateError(e)); }
  };
  const must = ({ data, error }) => { if (error) throw error; return data; };
  return {
    async load() {
      return wrap(async () => must(await sb.from('apartments')
        .select('id,apartment_no,first_name,orientation,floor,measured_at,updated_at,rooms(position,label,set_temp,actual_temp,delta,feeling)')
        .order('apartment_no')));
    },
    async currentApt() {
      const { data } = await sb.auth.getSession();
      return data.session ? normalizeAptNo(data.session.user.user_metadata?.apartment_no) : null;
    },
    async myName() {
      const { data } = await sb.auth.getSession();
      return data.session ? (data.session.user.user_metadata?.first_name || '') : '';
    },
    async signUp(no, pw, firstName) {
      return wrap(async () => {
        const data = must(await sb.auth.signUp({ email: aptEmail(no), password: pw, options: { data: { apartment_no: normalizeAptNo(no), first_name: firstName } } }));
        if (!data.session) {
          // Supabase ismert lakásszámnál is "sikert" adhat, munkamenet nélkül
          if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0)
            throw new Error('User already registered');
          throw new Error('A regisztráció megerősítésre vár. A Supabase-ben ki kell kapcsolni az e-mail-megerősítést.');
        }
        return must(await sb.rpc('issue_recovery_code'));
      });
    },
    async signIn(no, pw) {
      return wrap(async () => { must(await sb.auth.signInWithPassword({ email: aptEmail(no), password: pw })); });
    },
    async signOut() { await sb.auth.signOut(); },
    async save(p) { return wrap(async () => must(await sb.rpc('save_my_apartment', { p }))); },
    async newRecoveryCode() { return wrap(async () => must(await sb.rpc('issue_recovery_code'))); },
    async resetPassword(no, code, pw) {
      return wrap(async () => {
        const data = must(await sb.rpc('reset_password_with_code', { p_apartment_no: normalizeAptNo(no), p_code: code, p_new_password: pw }));
        if (!data || !data.ok) throw new Error((data && data.error) || 'Ismeretlen hiba.');
        return data.recovery_code;
      });
    },
    async changePassword(pw) { return wrap(async () => { must(await sb.auth.updateUser({ password: pw })); }); },
    async deleteMe() {
      return wrap(async () => { must(await sb.rpc('delete_my_account')); await sb.auth.signOut({ scope: 'local' }); });
    },
    // Tippek, trükkök
    async loadTips() {
      return wrap(async () => {
        const { data: sess } = await sb.auth.getSession();
        const uid = sess.session?.user?.id || null;
        const tips = must(await sb.from('tips').select('id,parent_id,body,stars,created_at').order('created_at'));
        const starred = uid ? must(await sb.from('tip_stars').select('tip_id')).map(r => r.tip_id) : [];
        const own = new Set(uid ? (must(await sb.rpc('my_tip_ids')) || []).map(r => (typeof r === 'string' ? r : r.my_tip_ids)) : []);
        return { tips: tips.map(t => ({ ...t, mine: own.has(t.id) })), starred, uid };
      });
    },
    async addTip(body, parent) { return wrap(async () => must(await sb.rpc('add_tip', { p_body: body, p_parent: parent || null }))); },
    async deleteTip(id) { return wrap(async () => { must(await sb.rpc('delete_tip', { p_id: id })); }); },
    async toggleStar(id) { return wrap(async () => must(await sb.rpc('toggle_tip_star', { p_id: id }))); },
  };
}

// ---------------------------------------------------------------------
// Backend: bemutató mód (mintaadatok, a böngészőben tárolva)
// ---------------------------------------------------------------------
function seededRandom(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
function demoTips() {
  const d = h => new Date(Date.now() - h * 3600e3).toISOString();
  return [
    { id: 't1', author_id: '302', parent_id: null, author_name: 'Kati', seedStars: 7, created_at: d(70), body: 'Éjszakára sem veszem lejjebb 2 foknál többel. Ha nagyon lehűl a lakás, reggel órákig tart, mire visszamelegszik, és közben a padló is hideg marad.' },
    { id: 't2', author_id: '505', parent_id: null, author_name: 'Gábor', seedStars: 4, created_at: d(40), body: 'Szellőztetésnél inkább 5 percre nyitom ki teljesen az ablakot, mint hogy egész nap bukóban legyen. A bukóra nyitott ablak alatt a termosztát folyton fűtést kér.' },
    { id: 't3', author_id: '104', parent_id: null, author_name: 'Éva', seedStars: 2, created_at: d(10), body: 'Ne tegyetek bútort vagy függönyt a termosztát elé, mert akkor rossz helyen mér.' },
    { id: 'r1', author_id: '611', parent_id: 't1', author_name: 'Péter', seedStars: 3, created_at: d(60), body: 'Nálunk is ez vált be, 21 nappal, 19 éjjel.' },
    { id: 'r2', author_id: '207', parent_id: 't2', author_name: 'Zsuzsa', seedStars: 1, created_at: d(30), body: 'Plusz egy: szellőztetés alatt érdemes a termosztátot lejjebb venni.' },
  ];
}

function demoSeed() {
  const rnd = seededRandom(20261201);
  const gauss = () => (rnd() + rnd() + rnd() - 1.5) / 1.5;
  const names = ['Anna', 'Péter', 'Katalin', 'Gábor', 'Zsófia', 'László', 'Eszter', 'Tamás', 'Judit', 'Balázs', 'Réka', 'András', 'Nóra', 'Zoltán', 'Ildikó', 'Márton', 'Dóra', 'Attila', 'Krisztina', 'Bence', 'Erika', 'Ádám', 'Lilla', 'Csaba', 'Orsolya', 'Dávid'];
  const bias = { S: 0.2, E: -0.9, W: -0.4, N: -2.0 };
  const labelsBy = n => Array.from({ length: n }, (_, i) => roomName(i + 1));
  const apts = [];
  let i = 0;
  for (let floor = 1; floor <= 6; floor++) {
    for (const o of ORI_ORDER) {
      if (rnd() < 0.08) continue;
      const n = 1 + Math.floor(rnd() * 4);
      const floorBias = floor === 6 ? -0.6 : floor === 1 ? -0.4 : 0;
      const rooms = labelsBy(n).map((label, idx) => {
        const set = 20 + Math.round(rnd() * 6) / 2;
        const roomBias = label === 'Nappali' ? -0.3 : label === '1. szoba' ? 0.2 : 0;
        const actual = round1(set + bias[o] + floorBias + roomBias - (n - 2) * 0.25 + gauss() * 0.9);
        const dd = actual - set + gauss() * 0.8;
        const feeling = dd < -1.1 ? -1 : dd > 0.7 ? 1 : 0;
        return { position: idx + 1, label, set_temp: set, actual_temp: actual, delta: round1(actual - set), feeling };
      });
      const day = new Date(); day.setDate(day.getDate() - Math.floor(rnd() * 6));
      day.setHours(rnd() < 0.85 ? 6 + Math.floor(rnd() * 3) : 14 + Math.floor(rnd() * 6), Math.floor(rnd() * 60), 0, 0);
      apts.push({
        id: 'demo-' + i, apartment_no: String(floor * 100 + ['S', 'E', 'W', 'N'].indexOf(o) * 3 + 1 + Math.floor(rnd() * 3)),
        first_name: names[i % names.length], orientation: o, floor, measured_at: day.toISOString(), rooms,
      });
      i++;
    }
  }
  // egyedi lakásszámok
  const seen = new Set();
  return apts.filter(a => (seen.has(a.apartment_no) ? false : seen.add(a.apartment_no)));
}
function demoBackend() {
  const KEY = 'futes-demo-v4';
  const read = () => {
    try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.apts) return s; } catch { /* üres */ }
    return { apts: demoSeed(), users: {}, session: null };
  };
  let db = read();
  const write = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* privát mód */ } };
  const code = () => {
    const a = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    let c = ''; for (let i = 0; i < 8; i++) c += a[Math.floor(Math.random() * a.length)];
    return c.slice(0, 4) + '-' + c.slice(4);
  };
  const normCode = c => { const v = String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return v.slice(0, 4) + '-' + v.slice(4, 8); };
  const delay = () => new Promise(r => setTimeout(r, 250));
  return {
    async load() { await delay(); return structuredClone(db.apts); },
    async currentApt() { return db.session; },
    async myName() { return (db.session && db.users[db.session]?.first_name) || ''; },
    async signUp(no, pw, firstName) {
      await delay(); no = normalizeAptNo(no);
      if (db.users[no] || db.apts.some(a => a.apartment_no === no)) throw new Error('Ez a lakás már regisztrált. Ha a tiéd, használd az „Elfelejtett jelszó” funkciót.');
      const c = code(); db.users[no] = { pw, code: c, first_name: firstName }; db.session = no; write(); return c;
    },
    async signIn(no, pw) {
      await delay(); no = normalizeAptNo(no);
      if (!db.users[no] || db.users[no].pw !== pw) throw new Error('Hibás lakásszám vagy jelszó.');
      db.session = no; write();
    },
    async signOut() { db.session = null; write(); },
    async save(p) {
      await delay();
      const no = db.session; if (!no) throw new Error('Nincs bejelentkezve.');
      const rooms = p.rooms.map((r, i) => ({ position: i + 1, label: r.label || null, set_temp: r.set_temp, actual_temp: r.actual_temp, delta: round1(r.actual_temp - r.set_temp), feeling: r.feeling }));
      const rec = { id: 'demo-' + no, apartment_no: no, first_name: p.first_name, orientation: p.orientation, floor: aptFloor(no), measured_at: p.measured_at, rooms };
      const idx = db.apts.findIndex(a => a.apartment_no === no);
      if (idx >= 0) db.apts[idx] = rec; else db.apts.push(rec);
      write();
    },
    async newRecoveryCode() { await delay(); const c = code(); db.users[db.session].code = c; write(); return c; },
    async resetPassword(no, c, pw) {
      await delay(); no = normalizeAptNo(no);
      if (!pw || pw.length < 6) throw new Error('A jelszó legalább 6 karakter legyen.');
      const u = db.users[no];
      if (!u || u.code !== normCode(c)) throw new Error('Hibás lakásszám vagy helyreállító kód.');
      u.pw = pw; u.code = code(); write(); return u.code;
    },
    async changePassword(pw) { await delay(); db.users[db.session].pw = pw; write(); },
    async deleteMe() {
      await delay(); const no = db.session;
      delete db.users[no]; db.apts = db.apts.filter(a => a.apartment_no !== no);
      db.tips = (db.tips || []).filter(t => t.author_id !== no);
      db.session = null; write();
    },
    async loadTips() {
      await delay();
      if (!db.tips) { db.tips = demoTips(); db.stars = {}; write(); }
      const ids = new Set(db.tips.map(t => t.id));
      const tips = db.tips.filter(t => !t.parent_id || ids.has(t.parent_id))
        .map(({ author_id, author_name, seedStars, ...t }) => ({ ...t, mine: !!db.session && author_id === db.session,
          stars: Object.values(db.stars || {}).filter(l => l.includes(t.id)).length + (seedStars || 0) }));
      return { tips: structuredClone(tips), starred: (db.stars || {})[db.session] || [], uid: db.session };
    },
    async addTip(body, parent) {
      await delay(); const no = db.session; if (!no) throw new Error('A hozzászóláshoz lépj be.');
      body = String(body || '').trim();
      if (body.length < 3) throw new Error('Írj legalább pár szót.');
      db.tips.push({ id: 'd' + Date.now(), author_id: no, parent_id: parent || null, body, seedStars: 0, created_at: new Date().toISOString() });
      write();
    },
    async deleteTip(id) {
      await delay();
      if (!db.tips.some(t => t.id === id && t.author_id === db.session)) throw new Error('Csak a saját hozzászólásodat törölheted.');
      db.tips = db.tips.filter(t => t.id !== id && t.parent_id !== id);
      write();
    },
    async toggleStar(id) {
      await delay(); const no = db.session; if (!no) throw new Error('A csillagozáshoz lépj be.');
      if (db.tips.find(t => t.id === id)?.author_id === no) throw new Error('A saját hozzászólásodat nem csillagozhatod.');
      db.stars = db.stars || {}; const l = db.stars[no] = db.stars[no] || [];
      const i = l.indexOf(id); if (i >= 0) l.splice(i, 1); else l.push(id);
      write();
    },
  };
}

// ---------------------------------------------------------------------
// Állapot
// ---------------------------------------------------------------------
const state = {
  api: null,
  tips: null, // { tips, starred:Set, uid }
  tipSort: 'top',
  apts: [],
  me: null, // bejelentkezett lakásszám
  loaded: false,
  loadError: null,
};
const myApt = () => state.apts.find(a => a.apartment_no === state.me) || null;
const visibleApts = () => state.apts;

async function reload() {
  if (!state.me) { state.apts = []; state.tips = null; state.loadError = null; state.loaded = true; return; }
  try {
    state.apts = (await state.api.load()).map(normalizeApt);
    state.loadError = null;
  } catch (e) {
    state.loadError = e.message || String(e);
  }
  state.loaded = true;
}

// ---------------------------------------------------------------------
// UI-segédek
// ---------------------------------------------------------------------
function toast(msg, type = '') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), 4200);
}
function openDialog(html, onMount) {
  const d = $('#dialog');
  d.innerHTML = `<div class="dlg">${html}</div>`;
  if (!d.open) d.showModal();
  onMount && onMount(d);
  return d;
}
function closeDialog() { const d = $('#dialog'); if (d.open) d.close(); }
function confirmDialog(title, body, okText = 'Igen', cancelText = 'Mégse') {
  return new Promise(resolve => {
    openDialog(`<h2>${title}</h2><p class="muted">${body}</p>
      <div class="dlg-actions"><button class="btn" data-x="0">${cancelText}</button><button class="btn btn-primary" data-x="1">${okText}</button></div>`, d => {
      const done = v => { closeDialog(); resolve(v); };
      $$('[data-x]', d).forEach(b => b.addEventListener('click', () => done(b.dataset.x === '1')));
      d.addEventListener('cancel', () => resolve(false), { once: true });
    });
  });
}
function showRecoveryCode(code, then) {
  openDialog(`
    <h2>🔑 A helyreállító kódod</h2>
    <p class="muted">Ezzel a kóddal tudsz új jelszót beállítani, ha elfelejtenéd. <b>Csak most látod</b> – fotózd le, írd fel vagy töltsd le.</p>
    <div class="code-box" id="rc-code">${esc(code)}</div>
    <div class="toolbar">
      <button class="btn btn-sm" id="rc-copy">📋 Másolás</button>
      <button class="btn btn-sm" id="rc-dl">⬇️ Letöltés (.txt)</button>
    </div>
    <label class="check"><input type="checkbox" id="rc-ok"> Elmentettem a helyreállító kódot.</label>
    <div class="dlg-actions"><button class="btn btn-primary" id="rc-next" disabled>Tovább</button></div>`, d => {
    d.addEventListener('cancel', e => e.preventDefault());
    $('#rc-copy', d).onclick = async () => { try { await navigator.clipboard.writeText(code); toast('Kód a vágólapon.'); } catch { toast('Nem sikerült másolni – írd fel kézzel.', 'error'); } };
    $('#rc-dl', d).onclick = () => {
      const blob = new Blob([`Fűtés-felmérés\nLakás: ${state.me}\nHelyreállító kód: ${code}\n\nÚj jelszó beállítása: ${location.origin}${location.pathname}#/elfelejtett\n`], { type: 'text/plain' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `futes-helyreallito-kod-${(state.me || '').replace(/[^0-9A-Z]+/gi, '-')}.txt`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    $('#rc-ok', d).onchange = e => { $('#rc-next', d).disabled = !e.target.checked; };
    $('#rc-next', d).onclick = () => { closeDialog(); then && then(); };
  });
}

// Csak a regisztrációnál jelenik meg – javaslat, nem kötelező.
const measureTip = () => `
  <div class="banner info"><span class="ico">💡</span><div><strong>Mielőtt mérsz:</strong>
  <ul class="tip-list"><li>A termosztát legalább <b>2 napja ugyanarra az értékre</b> legyen beállítva.</li></ul></div></div>`;

// A ház fotója (Kartács utcai oldal) – dekoratív fejléc.
function photoHero(inner, small = false) {
  return `<section class="photo-hero ${small ? 'small' : ''}">
    <picture><source media="(max-width: 700px)" srcset="assets/img/haz-kartacs-800.webp">
      <img src="assets/img/haz-kartacs.webp" alt="A ház a Kartács utca felől" loading="eager" decoding="async"></picture>
    <div class="photo-hero-shade"></div>
    <div class="photo-hero-body">${inner}</div>
    <span class="photo-hero-caption">📍 Kartács utcai oldal (északi)</span>
  </section>`;
}

// ------------------------------ Hőérzet ------------------------------
const FEEL = {
  '-1': { key: -1, label: 'Hidegebb', long: 'hidegnek érzi', emoji: '🥶', cls: 'cold' },
  '0': { key: 0, label: 'Pont jó', long: 'pont jónak érzi', emoji: '🙂', cls: 'ok' },
  '1': { key: 1, label: 'Melegebb', long: 'melegnek érzi', emoji: '🥵', cls: 'hot' },
};
const FEEL_ORDER = [-1, 0, 1];
const feelBadge = f => (f == null || !FEEL[f] ? '<span class="muted" title="nincs megadva">–</span>'
  : `<span class="feel feel-${FEEL[f].cls}" title="Hőérzet: ${FEEL[f].label}">${FEEL[f].emoji}<span class="feel-txt"> ${FEEL[f].label}</span></span>`);
const feelEmoji = f => (f == null || !FEEL[f] ? '' : `<span class="feel-e" title="Hőérzet: ${FEEL[f].label}">${FEEL[f].emoji}</span>`);
function feelStats(rooms) {
  const rs = rooms.filter(r => r.feeling != null);
  const c = { '-1': 0, '0': 0, '1': 0 };
  rs.forEach(r => { c[r.feeling]++; });
  return { n: rs.length, c, share: f => (rs.length ? c[f] / rs.length : 0) };
}
function feelBar(rooms) {
  const st = feelStats(rooms);
  if (!st.n) return '<div class="feelbar empty"><span>nincs adat</span></div>';
  return `<div class="feelbar" title="${FEEL_ORDER.map(f => `${FEEL[f].label}: ${st.c[f]}`).join(' · ')}">${FEEL_ORDER.map(f => {
    const pct = st.share(f) * 100;
    return pct ? `<span class="fb fb-${FEEL[f].cls}" style="width:${pct}%">${pct >= 12 ? `${FEEL[f].emoji} ${nf0.format(pct)}%` : ''}</span>` : '';
  }).join('')}</div>`;
}
function feelRows(items) {
  return `<div class="feelrows">${items.map(it => `<div class="feelrow"><div class="dbar-label">${it.label}<small>${feelStats(it.rooms).n} szoba</small></div>${feelBar(it.rooms)}</div>`).join('')}
    <div class="legend">${FEEL_ORDER.map(f => `<span><span class="feel-dot feel-${FEEL[f].cls}"></span>${FEEL[f].emoji} ${FEEL[f].label}</span>`).join('')}</div></div>`;
}
// Mérés és érzet összevetése: mekkora az átlagos Δ azoknál, akik hidegnek / jónak / melegnek érzik.
function feelVsDelta(rooms) {
  return divergingBars(FEEL_ORDER.map(f => {
    const d = rooms.filter(r => r.feeling === f).map(r => r.delta);
    return { label: `${FEEL[f].emoji} ${FEEL[f].label}`, sub: `${d.length} szoba`, value: avg(d), min: d.length ? Math.min(...d) : null, max: d.length ? Math.max(...d) : null };
  }), { emptyText: 'Még nincs hőérzet-adat.' });
}

function legendHtml() {
  return `<div class="legend">
    <span class="lvl-cold2"><i></i>≤ −1,5 hideg</span><span class="lvl-cold1"><i></i>kissé hideg</span>
    <span class="lvl-ok"><i></i>±0,5 rendben</span><span class="lvl-hot1"><i></i>kissé meleg</span><span class="lvl-hot2"><i></i>≥ +1,5 túlfűtött</span></div>`;
}

function animateNumbers(root) {
  $$('[data-count]', root).forEach(el => {
    const target = Number(el.dataset.count);
    const dec = Number(el.dataset.dec || 0);
    const signed = el.dataset.signed === '1';
    const f = new Intl.NumberFormat('hu-HU', { minimumFractionDigits: dec, maximumFractionDigits: dec });
    const render = v => {
      if (!signed) return f.format(v);
      const r = Number(v.toFixed(dec));
      return (r > 0 ? '+' : r < 0 ? '−' : '±') + f.format(Math.abs(r));
    };
    const t0 = performance.now(), dur = 900;
    const step = t => {
      const p = clamp((t - t0) / dur, 0, 1), e = 1 - Math.pow(1 - p, 3);
      el.textContent = render(target * e);
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}
function animateBars(root) {
  requestAnimationFrame(() => requestAnimationFrame(() => {
    $$('.dbar-fill', root).forEach(el => { el.style.left = el.dataset.left; el.style.width = el.dataset.width; });
  }));
}
const countSpan = (v, dec = 0, signed = false) =>
  v == null || Number.isNaN(v) ? '–' : `<span data-count="${v}" data-dec="${dec}" data-signed="${signed ? 1 : 0}">${signed ? fmtD(v) : dec ? nf1.format(v) : nf0.format(v)}</span>`;

// ---------------------------------------------------------------------
// Diagramok
// ---------------------------------------------------------------------
// Kitöltött lakások emeletenként (a KPI-kártyába)
function floorCounts(apts) {
  const floors = [...new Set(apts.map(a => a.floor).filter(f => f != null))].sort((x, y) => y - x);
  const max = Math.max(1, ...floors.map(f => apts.filter(a => a.floor === f).length));
  return `<ul class="floor-count">${floors.map(f => {
    const n = apts.filter(a => a.floor === f).length;
    return `<li><span class="fc-l">${floorLabel(f)}</span><span class="fc-bar"><i style="width:${(n / max) * 100}%"></i></span><b>${n}</b></li>`;
  }).join('')}</ul>`;
}

// Átlagos Δ emeletenként (a Házátlag KPI-kártyába): kis kétirányú sáv 0 körül
function floorDeltas(apts) {
  const floors = [...new Set(apts.map(a => a.floor).filter(f => f != null))].sort((x, y) => y - x);
  const rows = floors.map(f => ({ f, d: statsFor(apts.filter(a => a.floor === f)).delta })).filter(r => r.d != null);
  const ext = Math.max(1, ...rows.map(r => Math.abs(r.d)));
  return `<ul class="floor-count floor-delta">${rows.map(({ f, d }) => {
    const w = Math.abs(d) / ext * 50;
    return `<li><span class="fc-l">${floorLabel(f)}</span><span class="fd-bar"><i class="lvl-${deltaLevel(d)}" style="${d < 0 ? 'right:50%' : 'left:50%'};width:${w}%"></i></span><b class="text-lvl lvl-${deltaLevel(d)}">${fmtD(d)}</b></li>`;
  }).join('')}</ul>`;
}

// Fekvések sorrendje a leghidegebbtől (a KPI-kártyába)
function oriRanking(byOri) {
  const list = ORI_ORDER.filter(o => byOri[o].delta != null).sort((a, b) => byOri[a].delta - byOri[b].delta);
  return `<ol class="ori-rank">${list.map((o, i) => `<li><a href="#/fekves/${ORI[o].slug}"><span class="r-n">${i + 1}.</span><span class="ori-dot" style="--c:var(--ori-${o})"></span><span class="r-name">${ORI[o].name}</span>
    <b class="text-lvl lvl-${deltaLevel(byOri[o].delta)}">${fmtD(byOri[o].delta)} °C</b><span class="r-c">${byOri[o].apts} lakás</span></a></li>`).join('')}</ol>`;
}

function kpi(label, valueHtml, sub, tint) {
  return `<div class="card kpi" style="--kpi-tint:${tint || 'transparent'}"><div class="k-label">${label}</div><div class="k-value">${valueHtml}</div><div class="k-sub">${sub || ''}</div></div>`;
}

function divergingBars(items, { emptyText = 'Még nincs elég adat.' } = {}) {
  const rows = items.filter(i => i.value != null);
  if (!rows.length) return `<p class="muted">${emptyText}</p>`;
  const ext = Math.max(1.5, ...rows.flatMap(r => [Math.abs(r.value), Math.abs(r.min ?? 0), Math.abs(r.max ?? 0)]));
  const S = Math.ceil(ext * 2) / 2;
  const pos = v => 50 + (clamp(v, -S, S) / S) * 50;
  return `<div class="dbars">${rows.map(r => {
    const p = pos(r.value);
    const range = r.min != null && r.max != null && r.max > r.min
      ? `<div class="dbar-range" style="left:${pos(r.min)}%;width:${pos(r.max) - pos(r.min)}%" title="min ${fmtD(r.min)} · max ${fmtD(r.max)}"></div>` : '';
    return `<div class="dbar" ${r.href ? `role="link" tabindex="0" data-href="${r.href}" style="cursor:pointer"` : ''}>
      <div class="dbar-label">${r.label}<small>${r.sub || ''}</small></div>
      <div class="dbar-track"><div class="dbar-zero"></div>${range}
        <div class="dbar-fill lvl-${deltaLevel(r.value)}" data-left="${Math.min(50, p)}%" data-width="${Math.abs(p - 50)}%"></div></div>
      <div class="dbar-val text-lvl lvl-${deltaLevel(r.value)}">${fmtD(r.value)}</div></div>`;
  }).join('')}
  <div class="dbar-axis"><span></span><div><span>${fmtD(-S)} °C</span><span>0</span><span>${fmtD(S)} °C</span></div><span></span></div></div>`;
}

// A ház alaprajzának geometriája (felülnézet, észak felfelé) – a dashboard és a fekvésválasztó közös rajza
const FP_SHAPE = '214.5,200.2 299.8,112.2 536.2,326.8 489.5,453.3 415.2,387.2 335.5,596.2 200.8,560.5 291.5,299.2';
const FP_SIDES = {
  N: 'M299.8,112.2 L536.2,326.8',
  E: 'M536.2,326.8 L489.5,453.3 L415.2,387.2 L335.5,596.2',
  S: 'M335.5,596.2 L200.8,560.5',
  W: 'M200.8,560.5 L291.5,299.2 L214.5,200.2 L299.8,112.2',
};
const fpBase = id => `<defs><pattern id="win${id}" width="18" height="18" patternUnits="userSpaceOnUse"><rect x="5" y="5" width="8" height="8" rx="2" fill="var(--border-strong)" opacity=".45"/></pattern>
      <clipPath id="clip${id}"><polygon points="${FP_SHAPE}"/></clipPath></defs>
    <polygon class="building" points="${FP_SHAPE}" stroke-linejoin="round"/>
    <rect x="150" y="100" width="420" height="520" fill="url(#win${id})" clip-path="url(#clip${id})"/>
    <g transform="translate(60 60)"><circle r="22" fill="var(--bg-elev)" stroke="var(--border-strong)"/>
      <path d="M0 -15 L6 4 L0 0 L-6 4 Z" fill="var(--hot2)"/><path d="M0 15 L6 -4 L0 0 L-6 -4 Z" fill="var(--text-3)"/>
      <text y="-29" text-anchor="middle" style="font-size:12px;font-weight:800;fill:var(--text-3)">É</text></g>`;

// Fekvésválasztó a rögzítő űrlapon: az alaprajz oldalaira kattintva is választható
function orientationPickerSvg(selected) {
  const lab = { N: [540, 165], E: [585, 480], S: [240, 630], W: [105, 345] };
  return `<svg class="fp-pick" viewBox="0 0 680 660" role="group" aria-label="A ház alaprajza: kattints arra az oldalra, amerre az ablakaid néznek">
    ${fpBase('p')}
    ${ORI_ORDER.map(o => `<g class="fp-side ${selected === o ? 'sel' : ''}" data-pick="${o}" style="--c:var(--ori-${o})">
      <path class="fp-hit" d="${FP_SIDES[o]}"/><path class="fp-band" d="${FP_SIDES[o]}"/>
      <text x="${lab[o][0]}" y="${lab[o][1]}" text-anchor="middle"><tspan class="fp-name" x="${lab[o][0]}">${ORI[o].name}</tspan><tspan class="fp-street" x="${lab[o][0]}" dy="20">${esc(ORI[o].street)}</tspan></text></g>`).join('')}
  </svg>`;
}

function compassSvg(byOri) {
  // A ház (Kartács u. 27) alaprajza a műholdkép alapján, valódi tájolással (észak felfelé).
  // Fekvések: Kartács utca felé = északi, Lehel utca felé = keleti,
  // a T lába (Hungária felé) = déli, a bal oldal (Csata utca felé) = nyugati.
  const side = (o, d, textPos) => {
    const s = byOri[o];
    const lvl = deltaLevel(s.delta);
    return `<g class="side" role="link" tabindex="0" data-href="#/fekves/${ORI[o].slug}" aria-label="${ORI[o].name} fekvés: átlagosan ${fmtD(s.delta)} fok, ${s.apts} lakás">
      <path class="band lvl-${lvl}" d="${d}" style="stroke:var(--lvl)"/>
      <text x="${textPos[0]}" y="${textPos[1]}" text-anchor="middle"><tspan class="t-street" x="${textPos[0]}">${ORI[o].name} · ${esc(ORI[o].street.replace(' felé', ''))}</tspan>
      <tspan class="t-val" x="${textPos[0]}" dy="24" style="fill:color-mix(in srgb, var(--lvl) 80%, var(--text))" >${s.delta == null ? '–' : fmtD(s.delta) + ' °C'}</tspan>
      <tspan class="t-n" x="${textPos[0]}" dy="17">${s.apts} lakás · ${s.rooms} szoba</tspan></text></g>`;
  };
  return `<svg viewBox="0 0 680 660" role="img" aria-label="A ház alaprajza felülnézetből, oldalanként az átlagos eltéréssel">
    ${fpBase('d')}
    ${side('N', FP_SIDES.N, [540, 150])}
    ${side('E', FP_SIDES.E, [590, 470])}
    ${side('S', FP_SIDES.S, [240, 612])}
    ${side('W', FP_SIDES.W, [110, 330])}
  </svg>
  <p class="muted small" style="text-align:center;margin-top:4px">A ház alaprajza felülnézetből, észak felfelé.</p>`;
}

function heatCell(list, extraCls = '') {
  if (!list.length) return `<td class="nodata">–</td>`;
  const st = statsFor(list);
  const low = st.apts < 3 ? ' low' : '';
  return `<td class="lvl-${deltaLevel(st.delta)}${low} ${extraCls}" title="${st.apts} lakás, ${st.rooms} szoba${low ? ' – kevés adat' : ''}">${fmtD(st.delta)}<small>${st.apts} lakás</small></td>`;
}
function heatmap(apts) {
  const floors = [...new Set(apts.map(a => a.floor).filter(f => f != null))].sort((x, y) => y - x);
  const rows = floors.map(f => {
    const onF = apts.filter(a => a.floor === f);
    return `<tr><th class="row">${floorLabel(f)}</th>${ORI_ORDER.map(o => heatCell(onF.filter(a => a.orientation === o))).join('')}${heatCell(onF, 'total')}</tr>`;
  }).join('');
  const totalRow = `<tr><th class="row">Átlag</th>${ORI_ORDER.map(o => heatCell(apts.filter(a => a.orientation === o), 'total')).join('')}${heatCell(apts, 'total')}</tr>`;
  return `<table class="heat"><thead><tr><th></th>${ORI_ORDER.map(o => `<th><span class="ori-cell" style="--c:var(--ori-${o});justify-content:center"><span class="ori-dot"></span>${ORI[o].name}</span></th>`).join('')}<th>Átlag</th></tr></thead>
    <tbody>${rows}${totalRow}</tbody></table>
    <p class="muted small" style="margin-top:6px">Halvány cella: 3-nál kevesebb lakás – óvatosan értelmezendő.</p>`;
}

function scatter(apts) {
  const pts = apts.flatMap(a => a.rooms.map(r => ({ ...r, a })));
  if (!pts.length) return `<p class="muted">Még nincs adat.</p>`;
  const vals = pts.flatMap(p => [p.set_temp, p.actual_temp]);
  const lo = Math.floor(Math.min(...vals) - 0.5), hi = Math.ceil(Math.max(...vals) + 0.5);
  const W = 640, H = 380, m = { l: 44, r: 16, t: 16, b: 40 };
  const x = v => m.l + ((v - lo) / (hi - lo)) * (W - m.l - m.r);
  const y = v => H - m.b - ((v - lo) / (hi - lo)) * (H - m.t - m.b);
  const ticks = []; for (let t = lo; t <= hi; t++) ticks.push(t);
  const every = ticks.length > 12 ? 2 : 1;
  const rnd = seededRandom(7);
  const dots = pts.map((p, i) => {
    const jx = (rnd() - 0.5) * 0.18, jy = (rnd() - 0.5) * 0.18;
    return `<circle class="pt" cx="${x(p.set_temp + jx).toFixed(1)}" cy="${y(p.actual_temp + jy).toFixed(1)}" r="6" style="fill:var(--ori-${p.a.orientation});animation-delay:${Math.min(i * 12, 700)}ms">
      <title>${esc(p.a.apartment_no)} · ${esc(p.label)}\nBeállított ${fmt(p.set_temp)} °C → tényleges ${fmt(p.actual_temp)} °C (${fmtD(p.delta)})</title></circle>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Szobánként a beállított és a tényleges hőmérséklet">
    <polygon class="zone-cold" points="${x(lo)},${y(lo)} ${x(hi)},${y(hi)} ${x(hi)},${y(lo)}"/>
    <polygon class="zone-hot" points="${x(lo)},${y(lo)} ${x(hi)},${y(hi)} ${x(lo)},${y(hi)}"/>
    <g class="grid">${ticks.filter((t, i) => i % every === 0).map(t => `<line x1="${x(t)}" x2="${x(t)}" y1="${y(lo)}" y2="${y(hi)}"/><line x1="${x(lo)}" x2="${x(hi)}" y1="${y(t)}" y2="${y(t)}"/>
      <text x="${x(t)}" y="${H - m.b + 16}" text-anchor="middle">${t}</text><text x="${m.l - 8}" y="${y(t) + 4}" text-anchor="end">${t}</text>`).join('')}</g>
    <line class="diag" x1="${x(lo)}" y1="${y(lo)}" x2="${x(hi)}" y2="${y(hi)}"/>
    <text class="zone-label" x="${x(hi) - 8}" y="${y(lo) - 10}" text-anchor="end" style="fill:var(--cold2)">hidegebb a beállítottnál</text>
    <text class="zone-label" x="${x(lo) + 8}" y="${y(hi) + 18}" style="fill:var(--hot2)">melegebb a beállítottnál</text>
    <text x="${(m.l + W - m.r) / 2}" y="${H - 6}" text-anchor="middle">Beállított hőmérséklet (°C)</text>
    <text transform="translate(12 ${(m.t + H - m.b) / 2}) rotate(-90)" text-anchor="middle">Tényleges (°C)</text>
    ${dots}</svg>
    <div class="legend" style="margin-top:8px">${ORI_ORDER.map(o => `<span style="--c:var(--ori-${o})"><i style="border-radius:50%"></i>${ORI[o].name}</span>`).join('')}</div>`;
}

function summaryTable(apts) {
  const rows = ORI_ORDER.map(o => ({ o, s: statsFor(apts.filter(a => a.orientation === o)) }));
  const tot = statsFor(apts);
  const tr = (label, s, cls = '') => `<tr class="${cls}"><td>${label}</td><td class="num">${s.apts}</td><td class="num">${s.rooms}</td>
    <td class="num">${fmt(s.set)}</td><td class="num">${fmt(s.actual)}</td><td class="num">${s.delta == null ? '–' : pill(s.delta)}</td>
    <td class="num">${fmtD(s.min)}</td><td class="num">${fmtD(s.max)}</td></tr>`;
  return `<div class="table-wrap"><table class="data"><thead><tr><th>Fekvés</th><th class="num">Lakás</th><th class="num">Szoba</th>
    <th class="num">Átl. beállított</th><th class="num">Átl. tényleges</th><th class="num">Átl. Δ</th><th class="num">Min Δ</th><th class="num">Max Δ</th></tr></thead>
    <tbody>${rows.map(({ o, s }) => tr(`<a class="ori-cell" style="--c:var(--ori-${o})" href="#/fekves/${ORI[o].slug}"><span class="ori-dot"></span>${ORI[o].name}</a>`, s)).join('')}
    ${tr('Összes', tot, 'total')}</tbody></table></div>`;
}

function roomTable(a) {
  const s = statsFor([a]);
  return `<div class="table-wrap"><table class="data"><thead><tr><th>Szoba</th><th class="num">Beállított</th><th class="num">Tényleges</th><th class="num">Δ</th><th>Hőérzet</th></tr></thead><tbody>
    ${a.rooms.map(r => `<tr><td>${esc(r.label)}</td><td class="num">${fmt(r.set_temp)} °C</td><td class="num">${fmt(r.actual_temp)} °C</td><td class="num">${pill(r.delta)}</td><td>${feelBadge(r.feeling)}</td></tr>`).join('')}
    <tr class="total"><td>Lakás átlaga</td><td class="num">${fmt(s.set)} °C</td><td class="num">${fmt(s.actual)} °C</td><td class="num">${pill(s.delta)}</td><td></td></tr>
  </tbody></table></div>`;
}

function aptItem(a, open = false) {
  const d = aptDelta(a);
  const mine = a.apartment_no === state.me;
  return `<details class="apt ${mine ? 'mine' : ''}" ${open ? 'open' : ''}>
    <summary><div class="apt-no">${esc(a.apartment_no)}</div>
      <div class="apt-who"><b>${esc(a.first_name)} ${mine ? '<span class="tag me">te</span>' : ''}</b>
        <span>${a.floor != null ? `${floorLabel(a.floor)} · ` : ''}${a.rooms.length} szoba · ${fmtDateTime(a.measured_at)}</span></div>
      <div class="dots">${a.rooms.map(r => `<span class="dot-lvl lvl-${deltaLevel(r.delta)}" title="${esc(r.label)}: ${fmtD(r.delta)}${r.feeling != null ? ' · ' + FEEL[r.feeling].label : ''}"></span>`).join('')}<span class="dots-feel">${a.rooms.map(r => feelEmoji(r.feeling)).join('')}</span></div>
      ${pill(d)}
      <svg class="chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M9 6l6 6-6 6"/></svg>
    </summary>
    <div class="apt-body">${roomTable(a)}</div></details>`;
}

// ---------------------------------------------------------------------
// Nézetek
// Hány lakásból / szobából számol egy kártya
function basis(apts) {
  const rooms = apts.reduce((n, a) => n + a.rooms.length, 0);
  return `<span class="basis" title="Ennyi lakás adataiból számolva">🏠 ${apts.length} lakás · ${rooms} szoba</span>`;
}

// Lakás rögzítése gomb: minden nézetben, amíg a látogatónak nincs rögzített lakása
function recordCta(size = '') {
  if (!state.me) return `<a class="btn btn-primary ${size}" href="#/regisztracio">＋ Rögzítsd a lakásod</a>`;
  if (!myApt()) return `<a class="btn btn-primary ${size}" href="#/szerkesztes">＋ Add meg a lakásod adatait</a>`;
  return `<a class="btn ${size}" href="#/szerkesztes">✏️ Saját adataim módosítása</a>`;
}

// ---------------------------------------------------------------------
function viewOverview() {
  const apts = visibleApts();
  const s = statsFor(apts);
  const byOri = Object.fromEntries(ORI_ORDER.map(o => [o, statsFor(apts.filter(a => a.orientation === o))]));
  const coldest = ORI_ORDER.filter(o => byOri[o].delta != null).sort((a, b) => byOri[a].delta - byOri[b].delta)[0];
  const cta = !state.me
    ? `<a class="btn btn-primary btn-lg" href="#/regisztracio">＋ Rögzítsd a lakásod</a>`
    : !myApt() ? `<a class="btn btn-primary btn-lg" href="#/szerkesztes">＋ Add meg a lakásod adatait</a>`
      : `<a class="btn" href="#/sajat">Saját lakásom →</a>`;

  if (!state.apts.length) {
    return `<div class="stack fade-in">
      ${photoHero('<div class="eyebrow">Fűtés-felmérés</div><h1>Hogyan fűt a ház?</h1>')}
      <div class="card empty"><div class="em-ico">🌡️</div><h2>Még senki sem rögzített adatot</h2>
      <p class="muted">Légy te az első! Regisztrálj a lakásszámoddal, és add meg a termosztátjaid beállított és mért értékét.</p>${cta}</div></div>`;
  }

  const byFloor = [...new Set(apts.map(a => a.floor).filter(f => f != null))].sort((x, y) => y - x).map(f => {
    const st = statsFor(apts.filter(a => a.floor === f));
    return { label: floorLabel(f), sub: `${st.apts} lakás`, value: st.delta, min: st.min, max: st.max };
  });

  return `<div class="stack fade-in">
    ${photoHero(`<div class="eyebrow">Összesítő</div><h1>Hogyan fűt a ház?</h1>
      <p class="lead">A termosztáton beállított és a szobában mért hőmérséklet különbsége (Δ = tényleges − beállított). Negatív: hidegebb, pozitív: melegebb a beállítottnál.</p>
      <div class="toolbar">${cta}</div>`)}
    <div class="toolbar" style="justify-content:flex-end">${legendHtml()}</div>
    ${apts.length ? `
    <div class="grid-kpi">
      ${kpi('Kitöltött lakások', countSpan(s.apts), `${s.rooms} termosztát${floorCounts(apts)}`, 'var(--accent)')}
      ${kpi('Házátlag Δ', `<span class="text-lvl lvl-${deltaLevel(s.delta)}">${countSpan(s.delta, 1, true)}<small>°C</small></span>`, deltaSentence(s.delta) + floorDeltas(apts), `var(--${deltaLevel(s.delta)})`)}
      ${kpi('Leghidegebb fekvés', coldest ? `<span style="color:var(--ori-${coldest})">${ORI[coldest].name}</span>` : '–', coldest ? `${fmtD(byOri[coldest].delta)} °C · ${ORI[coldest].street}${oriRanking(byOri)}` : '', coldest ? `var(--ori-${coldest})` : '')}
      ${(() => { const fs = feelStats(apts.flatMap(a => a.rooms)); const pct = v => (v == null ? '–' : nf0.format(v * 100) + '%');
        return kpi('Hidegnek érzik', `${countSpan(fs.n ? fs.share(-1) * 100 : null)}<small>%</small>`,
          `a szobák ennyi százalékát jelölték a lakók „hidegebb”-nek
          <ul class="feel-kpi">${FEEL_ORDER.map(f => `<li><span>${FEEL[f].emoji} ${FEEL[f].label}</span><b>${fs.n ? pct(fs.share(f)) : '–'}</b></li>`).join('')}</ul>`, 'var(--cold2)'); })()}
    </div>
    <div class="grid-2">
      <div class="card compass"><div class="card-head"><div><h2>Az épület oldalai</h2><p>Átlagos Δ fekvésenként – kattints egy oldalra a részletekért.</p></div>${basis(apts)}</div>${compassSvg(byOri)}</div>
      <div class="card"><div class="card-head"><div><h2>Fekvés × emelet</h2><p>Átlagos Δ (°C) – a tájolás vagy az emelet számít többet?</p></div>${basis(apts)}</div>
        <div class="table-wrap">${heatmap(apts)}</div></div>
    </div>
    <div class="grid-2">
      <div class="card"><div class="card-head"><div><h2>Átlagos Δ fekvés szerint</h2><p>Oszlop: átlag · vonal: legkisebb–legnagyobb szoba</p></div>${basis(apts)}</div>
        ${divergingBars(ORI_ORDER.map(o => ({ label: ORI[o].name, sub: `${byOri[o].apts} lakás`, value: byOri[o].delta, min: byOri[o].min, max: byOri[o].max, href: `#/fekves/${ORI[o].slug}` })))}</div>
      <div class="card"><div class="card-head"><div><h2>Átlagos Δ emelet szerint</h2><p>Oszlop: átlag · vonal: legkisebb–legnagyobb szoba</p></div>${basis(apts)}</div>
        ${divergingBars(byFloor)}</div>
    </div>
    <div class="grid-2">
      <div class="card"><div class="card-head"><div><h2>🌡️ Hőérzet fekvésenként</h2><p>Milyennek érzik a lakók a szobáikat – a számok mellett ez is sokat mond.</p></div>${basis(apts)}</div>
        ${feelRows([...ORI_ORDER.map(o => ({ label: ORI[o].name, rooms: apts.filter(a => a.orientation === o).flatMap(a => a.rooms) })), { label: '<b>Összes</b>', rooms: apts.flatMap(a => a.rooms) }])}</div>
      <div class="card"><div class="card-head"><div><h2>Érzet és mérés</h2><p>Átlagos Δ aszerint, hogy a lakó hogyan érzi a szobát. Ha a „hidegebb” csoport Δ-ja is negatív, a mérés igazolja az érzetet.</p></div>${basis(apts)}</div>
        ${feelVsDelta(apts.flatMap(a => a.rooms))}</div>
    </div>
    <div class="card scatter"><div class="card-head"><div><h2>Minden termosztát egy ponton</h2><p>A szaggatott vonalon egyezik a beállított és a mért érték. Alatta hidegebb, felette melegebb a szoba.</p></div>${basis(apts)}</div>${scatter(apts)}</div>
    <div class="card"><div class="card-head"><div><h2>Összesítő táblázat</h2><p>Szobánként súlyozott átlagok (°C)</p></div>${basis(apts)}</div>${summaryTable(apts)}</div>
    <div class="card share-card"><div class="qr-mini">${window.qrcode ? qrSvg(shareUrl(), 72) : ''}</div>
      <div><h2>Minél több lakás, annál pontosabb a kép</h2><p class="muted">Oszd meg a linket vagy a QR-kódot a szomszédokkal, vagy nyomtass névjegykártya méretű kártyákat a postaládákba.</p></div>
      <button class="btn btn-primary" data-share>📱 Megosztás</button></div>
    ` : ''}
  </div>`;
}

function viewOrientation(o) {
  const apts = visibleApts();
  const inO = apts.filter(a => a.orientation === o.key);
  const s = statsFor(inO);
  const house = statsFor(apts);
  const diff = s.delta != null && house.delta != null ? s.delta - house.delta : null;
  const byBucket = [1, 2, 3, 4].map(b => {
    const st = statsFor(inO.filter(a => roomBucket(a) === b));
    return { label: bucketLabel(b), sub: `${st.apts} lakás`, value: st.delta, min: st.min, max: st.max };
  });
  // Nappali kontra a többi szoba együtt
  const typeItems = [['Nappali', r => r.position === 1], ['Szobák összesen', r => r.position > 1]].map(([label, pick]) => {
    const rs = inO.flatMap(a => a.rooms.filter(pick));
    const d = rs.map(r => r.delta);
    const n = inO.filter(a => a.rooms.some(pick)).length;
    return { label, sub: `${d.length} helyiség · ${n} lakás`, value: avg(d), min: d.length ? Math.min(...d) : null, max: d.length ? Math.max(...d) : null };
  });
  const sorted = [...inO].sort((a, b) => (b.floor ?? -9) - (a.floor ?? -9) || a.apartment_no.localeCompare(b.apartment_no, 'hu', { numeric: true }));
  const floorItems = [...new Set(inO.map(a => a.floor).filter(f => f != null))].sort((x, y) => y - x).map(f => {
    const st = statsFor(inO.filter(a => a.floor === f));
    return { label: floorLabel(f), sub: `${st.apts} lakás`, value: st.delta, min: st.min, max: st.max };
  });

  return `<div class="stack fade-in" style="--c:var(--ori-${o.key})">
    <div class="hero"><div><div class="eyebrow"><span class="ori-dot" style="--c:var(--ori-${o.key})"></span>Fekvés</div>
      <h1>${o.name} lakások</h1><p class="lead">${o.street} néző lakások. ${inO.length ? `A lakások emelet szerint, fentről lefelé.` : ''}</p></div>
      <div class="toolbar">${s.delta != null ? pill(s.delta, 'lg') : ''}${inO.length ? recordCta() : ''}</div></div>
    <div class="toolbar" style="justify-content:flex-end">${legendHtml()}</div>
    ${inO.length ? `
    <div class="grid-kpi">
      ${kpi('Lakások', countSpan(s.apts), `${apts.length} lakásból`, `var(--ori-${o.key})`)}
      ${kpi('Termosztátok', countSpan(s.rooms), `átl. ${nf1.format(s.rooms / s.apts)} / lakás`, `var(--ori-${o.key})`)}
      ${kpi('Átlagos Δ', `<span class="text-lvl lvl-${deltaLevel(s.delta)}">${countSpan(s.delta, 1, true)}<small>°C</small></span>`, deltaSentence(s.delta), `var(--${deltaLevel(s.delta)})`)}
      ${kpi('A házátlaghoz képest', `${countSpan(diff, 1, true)}<small>°C</small>`, diff == null ? '' : Math.abs(diff) < 0.05 ? 'pont a házátlag' : `${nf1.format(Math.abs(diff))} °C-kal ${diff < 0 ? 'hidegebb' : 'melegebb'}, mint a ház átlaga`, diff < 0 ? 'var(--cold2)' : 'var(--hot1)')}
    </div>
    <div class="grid-2">
      <div class="card"><div class="card-head"><div><h2>Szobaszám szerint</h2><p>${o.name} lakások átlagos Δ-ja a lakásméret szerint</p></div>${basis(inO)}</div>${divergingBars(byBucket)}</div>
      <div class="card"><div class="card-head"><div><h2>Nappali és szobák</h2><p>A nappali és a többi szoba együttes átlagos Δ-ja</p></div>${basis(inO)}</div>${divergingBars(typeItems)}</div>
    </div>
    <div class="grid-2">
      <div class="card"><div class="card-head"><div><h2>Emelet szerint</h2><p>${o.name} lakások átlagos Δ-ja emeletenként</p></div>${basis(inO)}</div>${divergingBars(floorItems)}</div>
      <div class="card"><div class="card-head"><div><h2>🌡️ Hőérzet</h2><p>Nappali és szobák: milyennek érzik a ${o.name.toLowerCase()} lakások lakói</p></div>${basis(inO)}</div>
        ${feelRows([{ label: 'Nappali', rooms: inO.flatMap(a => a.rooms.filter(r => r.position === 1)) }, { label: 'Szobák összesen', rooms: inO.flatMap(a => a.rooms.filter(r => r.position > 1)) }, { label: '<b>Összes</b>', rooms: inO.flatMap(a => a.rooms) }])}</div>
    </div>
    <div class="card"><div class="card-head"><div><h2>Lakások</h2><p>Kattints egy lakásra a szobánkénti adatokért. A pöttyök a szobák.</p></div>${basis(inO)}</div>
      <div class="apt-list">${sorted.map(a => aptItem(a)).join('')}</div></div>
    ` : `<div class="card empty"><div class="em-ico">🧭</div><h2>Ebből a fekvésből még nincs adat</h2>
      <p class="muted">Ha ${o.name.toLowerCase()} fekvésű lakásban laksz, rögzítsd elsőként!</p>
      <a class="btn btn-primary" href="${state.me ? '#/szerkesztes' : '#/regisztracio'}">Lakás rögzítése</a></div>`}
  </div>`;
}

// ------------------------------ Szobaszám szerinti bontás ------------------------------
function oriFilterChips(base, current) {
  const items = [['', 'Minden fekvés', '']].concat(ORI_ORDER.map(o => [ORI[o].slug, ORI[o].name, `<span class="ori-dot" style="--c:var(--ori-${o})"></span>`]));
  return `<div class="chips">${items.map(([slug, label, ico]) =>
    `<a class="chip" href="${base}${slug ? '/' + slug : ''}" ${slug === (current ? current.slug : '') ? 'aria-current="page"' : ''}>${ico}${label}</a>`).join('')}</div>`;
}

function bucketTable(list, b) {
  const maxPos = b;
  const row = (label, rooms, apts, cls = '') => {
    if (!rooms.length) return `<tr class="${cls}"><td>${label}</td><td class="num">0</td><td class="num">–</td><td class="num">–</td><td class="num">–</td><td class="num">–</td><td class="num">–</td><td class="num">–</td><td></td></tr>`;
    const d = rooms.map(r => r.delta);
    return `<tr class="${cls}"><td>${label}</td><td class="num">${apts}</td>
      <td class="num">${fmt(avg(rooms.map(r => r.set_temp)))}</td><td class="num">${fmt(Math.max(...rooms.map(r => r.set_temp)))}</td>
      <td class="num">${fmt(avg(rooms.map(r => r.actual_temp)))}</td><td class="num">${pill(avg(d))}</td>
      <td class="num">${fmtD(Math.min(...d))}</td><td class="num">${fmtD(Math.max(...d))}</td><td class="feelcell">${feelBar(rooms)}</td></tr>`;
  };
  const rows = [];
  for (let pos = 1; pos <= maxPos; pos++) {
    const withPos = list.filter(a => a.rooms.length >= pos);
    const rooms = withPos.map(a => a.rooms[pos - 1]);
    rows.push(row(`<b>${roomName(pos)}</b>`, rooms, withPos.length));
  }
  rows.push(row('Lakás átlag', list.flatMap(a => a.rooms), list.length, 'total'));
  return `<div class="table-wrap"><table class="data"><thead><tr><th>Szoba</th><th class="num">Lakás</th>
    <th class="num">Átl. beállított</th><th class="num">Max beállított</th><th class="num">Átl. tényleges</th><th class="num">Átl. Δ</th><th class="num">Min Δ</th><th class="num">Max Δ</th><th>Hőérzet</th></tr></thead>
    <tbody>${rows.join('')}</tbody></table></div>`;
}

function oriSummaryTable(list, maxPos) {
  const cols = Array.from({ length: maxPos }, (_, i) => i + 1);
  const row = (label, apts, cls = '') => {
    const s = statsFor(apts);
    if (!apts.length) return `<tr class="${cls}"><td>${label}</td><td class="num">0</td>${cols.map(() => '<td class="num muted">–</td>').join('')}<td class="num">–</td><td class="num">–</td><td class="num">–</td></tr>`;
    return `<tr class="${cls}"><td>${label}</td><td class="num">${s.apts}</td>
      ${cols.map(pos => {
        const d = apts.flatMap(a => a.rooms.filter(r => r.position === pos)).map(r => r.delta);
        return `<td class="num">${d.length ? pill(avg(d)) : '<span class="muted">–</span>'}</td>`;
      }).join('')}
      <td class="num">${fmt(s.set)}</td><td class="num">${fmt(s.actual)}</td><td class="num">${pill(s.delta)}</td></tr>`;
  };
  return `<div class="table-wrap"><table class="data"><thead><tr><th>Fekvés</th><th class="num">Lakás</th>
    ${cols.map(pos => `<th class="num">${roomName(pos)} Δ</th>`).join('')}
    <th class="num">Átl. beállított</th><th class="num">Átl. tényleges</th><th class="num">Átl. Δ</th></tr></thead><tbody>
    ${ORI_ORDER.map(k => row(`<a class="ori-cell" style="--c:var(--ori-${k})" href="#/fekves/${ORI[k].slug}"><span class="ori-dot"></span>${ORI[k].name}</a>`, list.filter(a => a.orientation === k))).join('')}
    ${row('Összes', list, 'total')}</tbody></table></div>`;
}

function viewRoomCounts(o) {
  const apts = visibleApts().filter(a => !o || a.orientation === o.key);
  const cards = [1, 2, 3, 4].map(b => {
    const list = apts.filter(a => roomBucket(a) === b);
    const s = statsFor(list);
    return `<div class="card"><div class="card-head"><div><h2>${bucketLabel(b)} lakások</h2>
      <p>${list.length} lakás · ${s.rooms} termosztát</p></div>
      ${s.delta != null ? pill(s.delta, 'lg') : ''}</div>
      ${list.length ? bucketTable(list, b) + (o ? '' : `<h3 class="subhead">Fekvésenként</h3>${oriSummaryTable(list, b)}`) : `<p class="muted">Még nincs ${bucketLabel(b)} lakás${o ? ' ebben a fekvésben' : ''}.</p>`}</div>`;
  }).join('');
  return `<div class="stack fade-in">
    <div class="hero"><div><div class="eyebrow">Szobaszám szerint</div><h1>1, 2, 3 és 4 szobás lakások</h1>
      <p class="lead">Lakásméretenként a beállított és a tényleges hőmérséklet, helyiségenkénti bontásban: nappali, 1. szoba, 2. szoba, 3. szoba.</p></div>
      <div class="toolbar">${recordCta()}</div></div>
    <div class="toolbar" style="justify-content:space-between">${oriFilterChips('#/szobaszam', o)}</div>
    ${!o && apts.length ? `<div class="card"><div class="card-head"><div><h2>Összesítő fekvésenként</h2><p>Minden lakás, helyiségenkénti átlagos Δ-val (°C)</p></div></div>${oriSummaryTable(apts, MAX_ROOMS)}</div>` : ''}
    ${cards}</div>`;
}

// ------------------------------ Lista ------------------------------
function viewList(o) {
  const apts = visibleApts().filter(a => !o || a.orientation === o.key)
    .sort((x, y) => ORI_ORDER.indexOf(x.orientation) - ORI_ORDER.indexOf(y.orientation)
      || x.rooms.length - y.rooms.length
      || x.apartment_no.localeCompare(y.apartment_no, 'hu', { numeric: true }));
  const maxRooms = Math.max(1, ...apts.map(a => a.rooms.length));
  const cols = Array.from({ length: maxRooms }, (_, i) => i + 1);
  let lastOri = null;
  const totalRow = (label, list, cls) => `<tr class="${cls}"><td colspan="4">${label} <span class="muted small">· ${list.length} lakás</span></td>
      ${cols.map(pos => {
        const rs = list.flatMap(a => a.rooms.filter(r => r.position === pos));
        return rs.length ? `<td class="roomcell"><span class="rc-temps">${fmt(avg(rs.map(r => r.set_temp)))} → ${fmt(avg(rs.map(r => r.actual_temp)))}</span>${pill(avg(rs.map(r => r.delta)))}</td>` : '<td class="muted">·</td>';
      }).join('')}
      <td class="num">${pill(statsFor(list).delta)}</td></tr>`;
  const body = apts.map((a, idx) => {
    let group = '';
    if (a.orientation !== lastOri) {
      lastOri = a.orientation;
      const s = statsFor(apts.filter(x => x.orientation === a.orientation));
      group = `<tr class="group"><td colspan="${5 + maxRooms}"><span class="ori-cell" style="--c:var(--ori-${a.orientation})"><span class="ori-dot"></span>${ORI[a.orientation].name}</span>
        <span class="muted small">· ${ORI[a.orientation].street} · ${s.apts} lakás · átlag ${fmtD(s.delta)} °C</span></td></tr>`;
    }
    const mine = a.apartment_no === state.me;
    return group + `<tr class="${mine ? 'me' : ''}">
      <td class="num">${a.rooms.length}</td>
      <td><b>${esc(a.apartment_no)}</b> ${mine ? '<span class="tag me">te</span>' : ''}</td>
      <td>${esc(a.first_name)}</td><td class="num">${a.floor == null ? '–' : a.floor === 0 ? 'fsz.' : a.floor}</td>
      ${cols.map(i => {
        const r = a.rooms[i - 1];
        return r ? `<td class="roomcell" title="${esc(r.label)}"><span class="rc-temps">${fmt(r.set_temp)} → ${fmt(r.actual_temp)}</span>${pill(r.delta)}${feelEmoji(r.feeling)}</td>` : '<td class="muted">·</td>';
      }).join('')}
      <td class="num">${pill(aptDelta(a))}</td></tr>`
      + (apts[idx + 1]?.orientation !== a.orientation
        ? totalRow(`${ORI[a.orientation].name} összesen`, apts.filter(x => x.orientation === a.orientation), 'subtotal') : '');
  }).join('') + (o ? '' : totalRow('Mindösszesen', apts, 'total'));
  return `<div class="stack fade-in">
    <div class="hero"><div><div class="eyebrow">Lista</div><h1>Minden lakás egy táblázatban</h1>
      <p class="lead">Sorrend: fekvés, azon belül szobaszám, majd lakásszám. Szobánként: beállított → tényleges (°C) és az eltérés. Minden fekvés végén összesítő sor (átlagok).</p></div>
      <div class="toolbar">${recordCta()}</div></div>
    <div class="toolbar" style="justify-content:space-between">${oriFilterChips('#/lista', o)}</div>
    <div class="card">${apts.length ? `<div class="table-wrap"><table class="data list-table"><thead><tr>
      <th class="num">Szoba&shy;szám</th><th>Lakás</th><th>Név</th><th class="num">Emelet</th>
      ${cols.map(i => `<th>${roomName(i)}</th>`).join('')}<th class="num">Átl. Δ</th></tr></thead>
      <tbody>${body}</tbody></table></div>` : '<p class="muted">Nincs megjeleníthető lakás.</p>'}</div></div>`;
}

function viewGate() {
  return `<div class="stack fade-in">
    ${photoHero(`<div class="eyebrow">Fűtés-felmérés · Kartács u. 27.</div><h1>Hogyan fűt a ház?</h1>
      <p class="lead">Lakóközösségi felmérés: szobánként rögzítjük a termosztáton beállított és a ténylegesen mért hőmérsékletet, valamint a hőérzetet. Az eredményeket a regisztrált lakók látják.</p>`)}
    <div class="auth-wrap"><div class="card auth-card stack">
      <div><h2>Az eredmények megtekintéséhez lépj be</h2>
      <p class="muted">A dashboardok, a lakáslista és a Tippek, trükkök csak belépés után érhetők el. Regisztrálni a lakásszámoddal tudsz, ez kb. 1 perc.</p></div>
      <a class="btn btn-primary btn-lg btn-block" href="#/belepes">Belépés</a>
      <a class="btn btn-block" href="#/regisztracio">Első alkalom? Regisztráció</a>
      <p class="muted small" style="text-align:center"><a href="#/adatkezeles">Adatkezelési tájékoztató</a></p></div></div></div>`;
}

function viewMine() {
  if (!state.me) {
    return `<div class="auth-wrap fade-in"><div class="card auth-card stack">
      <div><h1>Saját lakásom</h1><p class="muted">A saját adataid szerkesztéséhez lépj be a lakásszámoddal és a jelszavaddal.</p></div>
      <a class="btn btn-primary btn-lg btn-block" href="#/belepes">Belépés</a>
      <a class="btn btn-block" href="#/regisztracio">Első alkalom? Regisztráció</a></div></div>`;
  }
  const a = myApt();
  if (!a) {
    return `<div class="stack fade-in"><div class="card empty"><div class="em-ico">🏠</div><h2>Szia, ${esc(state.me)}!</h2>
      <p class="muted">Még nem adtad meg a lakásod adatait.</p><a class="btn btn-primary btn-lg" href="#/szerkesztes">Adatok megadása</a></div>
      ${accountCard()}</div>`;
  }
  const d = aptDelta(a);
  const sameOri = state.apts.filter(x => x.orientation === a.orientation).sort((x, y) => aptDelta(x) - aptDelta(y));
  const all = [...state.apts].sort((x, y) => aptDelta(x) - aptDelta(y));
  const rankO = sameOri.indexOf(a) + 1, rankAll = all.indexOf(a) + 1;
  const oS = statsFor(sameOri), hS = statsFor(state.apts);
  return `<div class="stack fade-in">
    <div class="card"><div class="mine-hero"><div class="stack" style="gap:8px">
      <div class="eyebrow muted small" style="font-weight:800;letter-spacing:.1em;text-transform:uppercase">Saját lakásom</div>
      <h1>${esc(a.apartment_no)} · ${esc(a.first_name)}</h1>
      <p class="muted"><span class="ori-cell" style="--c:var(--ori-${a.orientation})"><span class="ori-dot"></span>${ORI[a.orientation].name}</span> (${ORI[a.orientation].street})
        ${a.floor != null ? ` · ${floorLabel(a.floor)}` : ''} · ${a.rooms.length} szoba</p>
      <p class="muted small">Mérve: ${fmtDateTime(a.measured_at)}</p>
      <div class="toolbar" style="margin-top:6px"><a class="btn btn-primary" href="#/szerkesztes">✏️ Adatok módosítása / újramérés</a></div></div>
      <div class="big-delta lvl-${deltaLevel(d)}"><div class="v">${fmtD(d)}</div><div class="l">°C átlagos eltérés</div></div></div></div>
    <div class="rank-list">
      <div class="rank"><b>${rankO}. / ${sameOri.length}</b><span>leghidegebb a ${ORI[a.orientation].name.toLowerCase()} lakások közül</span></div>
      <div class="rank"><b>${rankAll}. / ${all.length}</b><span>leghidegebb az egész házban</span></div>
      <div class="rank"><b>${fmtD(oS.delta)} °C</b><span>a ${ORI[a.orientation].name.toLowerCase()} lakások átlaga</span></div>
      <div class="rank"><b>${fmtD(hS.delta)} °C</b><span>a házátlag</span></div>
    </div>
    <div class="card"><div class="card-head"><div><h2>Szobáim</h2><p>Δ = tényleges − beállított</p></div>${legendHtml()}</div>${roomTable(a)}</div>
    ${accountCard()}</div>`;
}

function accountCard() {
  return `<div class="card"><div class="card-head"><div><h2>Fiók</h2><p>Bejelentkezve: <b>${esc(state.me)}</b></p></div></div>
    <div class="toolbar"><button class="btn btn-sm" id="btn-pw">🔒 Jelszó módosítása</button>
    <button class="btn btn-sm" id="btn-code">🔑 Új helyreállító kód</button>
    <button class="btn btn-sm btn-ghost" id="btn-logout">Kilépés</button>
    <button class="btn btn-sm btn-danger" id="btn-delete">🗑️ Adataim törlése</button></div></div>`;
}

// ------------------------------ Szerkesztés ------------------------------
let draft = null;
// Hőmérsékletek fél fokos lépésekben
const half = v => Math.round(v * 2) / 2;
const setNum = r => (r.set_temp === '' || r.set_temp == null ? NaN : Number(r.set_temp));
const stepHalf = (v, d) => d > 0 ? Math.floor(v * 2 + 1e-6) / 2 + d : Math.ceil(v * 2 - 1e-6) / 2 + d;
function makeDraft() {
  const a = myApt();
  if (a) {
    return {
      first_name: a.first_name, orientation: a.orientation, floor: a.floor ?? '',
      measured_at: toLocalInput(new Date()),
      rooms: a.rooms.slice(0, MAX_ROOMS).map(r => ({ set_temp: r.set_temp, actual_temp: String(r.actual_temp).replace('.', ','), feeling: r.feeling })),
      existing: true,
    };
  }
  return { first_name: state.myName || '', orientation: '', floor: '', measured_at: toLocalInput(new Date()), rooms: [{ set_temp: '', actual_temp: '', feeling: null }], existing: false };
}

function viewEdit() {
  if (!state.me) { location.hash = '#/belepes'; return ''; }
  draft = makeDraft();
  return `<form class="stack fade-in" id="edit-form" novalidate>
    <div class="hero"><div><div class="eyebrow">${draft.existing ? 'Módosítás / újramérés' : 'Új rögzítés'}</div><h1>Lakás ${esc(state.me)}</h1>
      <p class="lead">Add meg a lakásod adatait, majd szobánként a termosztáton beállított és a ténylegesen mért hőmérsékletet.</p></div></div>
    ${measureTip()}
    <div class="card stack">
      <h2>A lakás</h2>
      <div class="form-row-2">
        <div class="field"><label for="f-name">Keresztnév <span class="req">*</span></label><input class="input" id="f-name" autocomplete="given-name" maxlength="40" value="${esc(draft.first_name)}" required placeholder="pl. Anna"></div>
        <div class="field"><span class="label">Emelet és ajtó</span><div class="input readonly">${esc(aptDescr(state.me) || '–')}</div><span class="hint">A lakásszámból számolva.</span></div>
      </div>
      <div class="field"><span class="label">Fekvés – merre néznek az ablakaid? <span class="req">*</span></span>
        <span class="hint">Kattints az alaprajzon arra az oldalra, amerre a lakásod ablakai néznek, vagy válassz lent.</span>
        <div class="fp-pick-wrap">${orientationPickerSvg(draft.orientation)}</div>
        <div class="ori-picker" role="radiogroup">${ORI_ORDER.map(k => `<div class="ori-opt" style="--c:var(--ori-${k})">
          <input type="radio" name="ori" id="ori-${k}" value="${k}" ${draft.orientation === k ? 'checked' : ''}>
          <label for="ori-${k}"><span class="ori-arrow"><svg width="16" height="16" viewBox="0 0 24 24" style="transform:rotate(${ORI[k].arrow}deg)"><path d="M12 3l6 9h-4v9h-4v-9H6z" fill="currentColor"/></svg></span>
          <b>${ORI[k].name}</b><span>${ORI[k].street}</span></label></div>`).join('')}</div></div>
      <div class="field"><span class="label">Hány szobás a lakás? (= termosztátok száma) <span class="req">*</span></span>
        <span class="hint">1 szobás: csak nappali · 2 szobás: nappali + 1 szoba · 3 szobás: nappali + 2 szoba · 4 szobás: nappali + 3 szoba</span>
        <div class="seg" id="room-count">${[1, 2, 3, 4].map(n => `<button type="button" data-n="${n}" aria-pressed="${draft.rooms.length === n}">${n}</button>`).join('')}</div></div>
    </div>
    <div class="card stack"><div class="card-head" style="margin:0"><div><h2>Szobák és termosztátok</h2><p>Beállított: amire a termosztát be van állítva. Tényleges: amit a termosztát mér és kijelez, vagy amit egy szobahőmérő mutat.</p></div></div>
      <div class="rooms-grid" id="rooms"></div></div>
    <div class="card stack">
      <div class="field"><label for="f-time">Mérés időpontja <span class="req">*</span></label><input class="input" id="f-time" type="datetime-local" value="${draft.measured_at}" required></div>
      <details class="small muted"><summary style="cursor:pointer;font-weight:700">Mérési útmutató</summary>
        <ul style="margin:8px 0 0;padding-left:18px">
          <li>A termosztát legalább 2 napja ugyanarra az értékre legyen beállítva.</li>
          <li>Tényleges hőmérsékletnek a termosztát által mért (kijelzett) értéket vagy egy szobahőmérő értékét add meg.</li>
          <li>Ha szobahőmérőt használsz, ne tedd közvetlenül radiátor mellé vagy napra, és várj pár percet, mielőtt leolvasod.</li></ul></details>
    </div>
    <div id="form-error" class="error-text" role="alert"></div>
    <div class="savebar"><div class="sum" id="save-sum"></div>
      <div class="toolbar"><a class="btn btn-ghost" href="#/sajat">Mégse</a><button class="btn btn-primary btn-lg" type="submit" id="btn-save">Mentés</button></div></div>
  </form>`;
}

function roomCardHtml(r, i) {
  const set = setNum(r), act = parseNum(r.actual_temp);
  const d = Number.isFinite(act) && Number.isFinite(set) ? round1(act - set) : null;
  return `<div class="room-card" data-i="${i}">
    <div class="rc-head"><span class="rc-num">${i === 0 ? '🛋️' : i}</span><h3 class="rc-title">${roomName(i + 1)}</h3></div>
    <div class="temps">
      <div class="field"><span class="label">Beállított °C <span class="req">*</span></span>
        <div class="stepper"><button type="button" data-step="-0.5" aria-label="csökkentés">−</button>
        <input data-k="set_temp" inputmode="decimal" value="${Number.isFinite(set) ? nf1.format(set) : ''}" placeholder="21,0" aria-label="${roomName(i + 1)} beállított hőmérséklet"><button type="button" data-step="0.5" aria-label="növelés">+</button></div></div>
      <div class="field"><span class="label">Tényleges °C <span class="req">*</span></span>
        <div class="stepper"><button type="button" data-astep="-0.5" aria-label="csökkentés">−</button>
        <input data-k="actual_temp" inputmode="decimal" value="${esc(r.actual_temp)}" placeholder="19,5" aria-label="${roomName(i + 1)} mért hőmérséklet"><button type="button" data-astep="0.5" aria-label="növelés">+</button></div></div>
    </div>
    <div class="rc-delta lvl-${deltaLevel(d)}" data-delta><span>${d == null ? 'Add meg a beállított és a mért értéket' : deltaSentence(d)}</span><b class="text-lvl">${d == null ? '' : fmtD(d) + ' °C'}</b></div>
    <div class="field"><span class="label">Hőérzet – milyennek érzed ezt a szobát? <span class="req">*</span></span>
      <div class="feel-pick" role="radiogroup" aria-label="${roomName(i + 1)} hőérzet">${FEEL_ORDER.map(f => `<button type="button" role="radio" class="feel-${FEEL[f].cls}" data-feel="${f}" aria-checked="${r.feeling === f}">${FEEL[f].emoji}<span>${FEEL[f].label}</span></button>`).join('')}</div></div>
  </div>`;
}

function mountEdit(root) {
  const form = $('#edit-form', root);
  if (!form) return;
  const roomsEl = $('#rooms', form);
  // fekvés: alaprajz és gombok szinkronban
  const syncOri = o => {
    draft.orientation = o;
    $$('.fp-side', form).forEach(g => g.classList.toggle('sel', g.dataset.pick === o));
  };
  $$('[data-pick]', form).forEach(g => {
    g.addEventListener('click', () => { const r = $(`#ori-${g.dataset.pick}`, form); r.checked = true; syncOri(r.value); });
  });
  $$('input[name="ori"]', form).forEach(r => r.addEventListener('change', () => syncOri(r.value)));
  const renderRooms = () => { roomsEl.innerHTML = draft.rooms.map(roomCardHtml).join(''); updateSummary(); };
  const updateDelta = i => {
    const r = draft.rooms[i], card = $(`.room-card[data-i="${i}"]`, roomsEl);
    const act = parseNum(r.actual_temp), set = setNum(r);
    const d = Number.isFinite(act) && Number.isFinite(set) ? round1(act - set) : null;
    const box = $('[data-delta]', card);
    box.className = `rc-delta lvl-${deltaLevel(d)}`;
    box.innerHTML = `<span>${d == null ? 'Add meg a beállított és a mért értéket' : deltaSentence(d)}</span><b class="text-lvl">${d == null ? '' : fmtD(d) + ' °C'}</b>`;
    updateSummary();
  };
  const updateSummary = () => {
    const ds = draft.rooms.map(r => parseNum(r.actual_temp) - setNum(r)).filter(Number.isFinite);
    const a = avg(ds);
    $('#save-sum').innerHTML = ds.length ? `Lakás átlaga: <b class="text-lvl lvl-${deltaLevel(a)}">${fmtD(a)} °C</b> · ${ds.length}/${draft.rooms.length} szoba kész` : `${draft.rooms.length} szoba`;
  };

  $('#room-count', form).addEventListener('click', e => {
    const b = e.target.closest('button[data-n]'); if (!b) return;
    const n = Number(b.dataset.n);
    while (draft.rooms.length < n) draft.rooms.push({ set_temp: '', actual_temp: '', feeling: null });
    draft.rooms.length = n;
    $$('#room-count button', form).forEach(x => x.setAttribute('aria-pressed', String(Number(x.dataset.n) === n)));
    renderRooms();
  });
  roomsEl.addEventListener('click', e => {
    const card = e.target.closest('.room-card'); if (!card) return;
    const i = Number(card.dataset.i), r = draft.rooms[i];
    const fb = e.target.closest('[data-feel]');
    if (fb) {
      r.feeling = Number(fb.dataset.feel);
      $$('[data-feel]', card).forEach(x => x.setAttribute('aria-checked', String(Number(x.dataset.feel) === r.feeling)));
      return;
    }
    const step = e.target.closest('[data-step]');
    if (step) {
      r.set_temp = Number.isFinite(setNum(r)) ? clamp(stepHalf(setNum(r), Number(step.dataset.step)), 10, 30) : 21;
      $('[data-k="set_temp"]', card).value = nf1.format(r.set_temp); updateDelta(i); return;
    }
    const astep = e.target.closest('[data-astep]');
    if (astep) {
      const cur = parseNum(r.actual_temp);
      const base = Number.isFinite(cur) ? cur : (Number.isFinite(setNum(r)) ? setNum(r) : 21);
      r.actual_temp = nf1.format(clamp(stepHalf(base, Number(astep.dataset.astep)), 5, 35));
      $('[data-k="actual_temp"]', card).value = r.actual_temp; updateDelta(i);
    }
  });
  roomsEl.addEventListener('input', e => {
    const card = e.target.closest('.room-card'); if (!card) return;
    const i = Number(card.dataset.i), k = e.target.dataset.k;
    if (k === 'actual_temp') { draft.rooms[i].actual_temp = e.target.value; updateDelta(i); }
    if (k === 'set_temp') { const v = parseNum(e.target.value); draft.rooms[i].set_temp = Number.isFinite(v) ? half(v) : ''; updateDelta(i); }
  });
  // beírt érték: kerekítés fél fokra, amikor elhagyja a mezőt
  roomsEl.addEventListener('change', e => {
    const k = e.target.dataset.k; if (!k) return;
    const i = Number(e.target.closest('.room-card').dataset.i);
    if (k === 'set_temp') e.target.value = Number.isFinite(setNum(draft.rooms[i])) ? nf1.format(setNum(draft.rooms[i])) : '';
    if (k === 'actual_temp') {
      const v = parseNum(e.target.value);
      if (Number.isFinite(v)) { draft.rooms[i].actual_temp = e.target.value = nf1.format(half(v)); updateDelta(i); }
    }
  });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const err = $('#form-error'); err.textContent = '';
    const first_name = $('#f-name').value.trim();
    const orientation = ($('input[name="ori"]:checked', form) || {}).value;
    const timeVal = $('#f-time').value;
    const problems = [];
    if (!first_name) problems.push('Add meg a keresztneved.');
    if (!orientation) problems.push('Válaszd ki a lakás fekvését.');
    const rooms = draft.rooms.map((r, i) => {
      const set = setNum(r), act = parseNum(r.actual_temp);
      if (!Number.isFinite(set) || set < 10 || set > 30) problems.push(`${roomName(i + 1)}: add meg a termosztáton beállított értéket (10–30 °C).`);
      if (!Number.isFinite(act) || act < 5 || act > 35) problems.push(`${roomName(i + 1)}: add meg a mért értéket (5–35 °C).`);
      if (r.feeling == null) problems.push(`${roomName(i + 1)}: válaszd ki a hőérzetet (hidegebb / pont jó / melegebb).`);
      return { label: roomName(i + 1), set_temp: half(set), actual_temp: half(act), feeling: r.feeling };
    });
    const t = timeVal ? new Date(timeVal) : null;
    if (!t || Number.isNaN(t.getTime())) problems.push('Add meg a mérés időpontját.');
    else if (t.getTime() > Date.now() + 10 * 60 * 1000) problems.push('A mérés időpontja nem lehet a jövőben.');
    if (problems.length) { err.innerHTML = problems.map(esc).join('<br>'); err.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }

    const iso = t.toISOString();
    const btn = $('#btn-save'); btn.disabled = true; btn.textContent = 'Mentés…';
    try {
      await state.api.save({ first_name, orientation, measured_at: iso, rooms });
      await reload();
      toast('Elmentve – köszönjük! 🎉');
      location.hash = '#/sajat';
    } catch (ex) {
      err.textContent = ex.message; btn.disabled = false; btn.textContent = 'Mentés';
    }
  });

  renderRooms();
}

// ------------------------------ Belépés / regisztráció ------------------------------
function viewLogin() {
  return `<div class="auth-wrap fade-in">${photoHero('', true)}
    <form class="card auth-card form-grid" id="login-form" novalidate>
      <div><h1>Belépés</h1><p class="muted">Lépj be a lakásszámoddal és a jelszavaddal az eredmények megtekintéséhez és a saját adataid szerkesztéséhez.</p></div>
      <div class="field"><label for="l-apt">Lakásszám</label><input class="input" id="l-apt" autocomplete="username" placeholder="pl. 504" inputmode="numeric" required></div>
      <div class="field"><label for="l-pw">Jelszó</label><input class="input" id="l-pw" type="password" autocomplete="current-password" required></div>
      <div class="error-text" id="l-err" role="alert"></div>
      <button class="btn btn-primary btn-lg btn-block" type="submit">Belépés</button>
      <div class="auth-links"><a href="#/regisztracio">Első alkalom? Regisztráció</a><a href="#/elfelejtett">Elfelejtett jelszó</a></div>
    </form></div>`;
}
function viewRegister() {
  return `<div class="auth-wrap fade-in">${photoHero('', true)}${measureTip()}
    <form class="card auth-card form-grid" id="reg-form" novalidate>
      <div><h1>Regisztráció</h1><p class="muted">A lakásszámod lesz az azonosítód. Lakásonként egy regisztráció lehetséges.</p></div>
      <div class="field"><label for="r-apt">Lakásszám</label><input class="input" id="r-apt" autocomplete="username" placeholder="pl. 504" inputmode="numeric" required>
        <span class="hint" id="r-apt-hint">Emelet + ajtószám, pl. <b>504</b> = 5. emelet, 04-es ajtó.</span></div>
      <div class="field"><label for="r-name">Keresztnév</label><input class="input" id="r-name" autocomplete="given-name" maxlength="40" placeholder="pl. Anna" required>
        <span class="hint">Csak a fekvés szerinti lakáslistákban jelenik meg.</span></div>
      <div class="field"><label for="r-pw">Jelszó</label><input class="input" id="r-pw" type="password" autocomplete="new-password" minlength="6" required><span class="hint">Legalább 6 karakter.</span></div>
      <div class="field"><label for="r-pw2">Jelszó még egyszer</label><input class="input" id="r-pw2" type="password" autocomplete="new-password" minlength="6" required></div>
      <div class="privacy-box"><b>🔒 Adatvédelem röviden</b>
        <ul><li>Az adatokat <b>kizárólag ehhez a fűtés-felméréshez</b> használjuk: a ház fűtésének kiértékeléséhez.</li>
        <li>Nem adjuk el, nem adjuk tovább reklám- vagy egyéb célra, és nem kapcsoljuk össze más adatokkal.</li>
        <li>Bármikor módosíthatod vagy <b>egy kattintással törölheted</b> az adataidat (Saját lakásom → Adataim törlése).</li>
        <li>A felmérés lezárása után az összes adat törlődik (${esc(CFG.retention || 'legkésőbb a fűtési szezon végén')}).</li></ul>
        <a href="#/adatkezeles" target="_blank">Teljes adatkezelési tájékoztató →</a></div>
      <label class="check"><input type="checkbox" id="r-ok"><span>Elolvastam az <a href="#/adatkezeles" target="_blank">adatkezelési tájékoztatót</a>, és hozzájárulok, hogy a lakásszámom és a mért adataim – a fekvés szerinti listákban a keresztnevem is – a felmérés céljára tárolva legyenek, és a felmérésben regisztrált lakók számára láthatók legyenek.</span></label>
      <div class="error-text" id="r-err" role="alert"></div>
      <button class="btn btn-primary btn-lg btn-block" type="submit">Regisztráció</button>
      <div class="auth-links"><a href="#/belepes">Már regisztráltam – belépés</a></div>
    </form></div>`;
}
// ------------------------------ Tippek, trükkök ------------------------------
const fmtAgo = iso => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'most';
  if (m < 60) return `${m} perce`;
  if (m < 60 * 24) return `${Math.round(m / 60)} órája`;
  if (m < 60 * 24 * 7) return `${Math.round(m / 1440)} napja`;
  return fmtDateTime(iso);
};
function tipBody(t) { return esc(t.body).replace(/\n/g, '<br>'); }
function starBtn(t) {
  const T = state.tips, mine = t.mine, on = T.starred.has(t.id);
  return `<button type="button" class="star-btn ${on ? 'on' : ''}" data-star="${t.id}" ${mine ? 'disabled title="A saját hozzászólásodat nem csillagozhatod"' : `aria-pressed="${on}" title="${on ? 'Csillag visszavonása' : 'Hasznos – csillagozom'}"`}>
    <span class="st">${on ? '★' : '☆'}</span><b>${t.stars}</b></button>`;
}
function tipMeta(t) {
  const mine = t.mine;
  return `<div class="tip-meta"><span class="tip-av">🏠</span><b>${mine ? 'Te' : 'Egy lakó'}</b>
    <span class="muted small">· ${fmtAgo(t.created_at)}</span>${mine ? `<button type="button" class="link-btn" data-deltip="${t.id}">Törlés</button>` : ''}</div>`;
}
function viewTips() {
  const intro = `<div class="hero"><div><div class="eyebrow">Közösség</div><h1>💡 Tippek, trükkök</h1>
    <p class="lead">Ki hogyan használja a fűtést? Oszd meg, mi vált be nálad, válaszolj mások tippjeire, és csillagozd, amit hasznosnak tartasz. Minden hozzászólás névtelen. A legtöbb csillagot kapott tippek kerülnek a lista elejére.</p></div></div>`;
  if (!state.tips) return `<div class="stack fade-in">${intro}<div class="loading"><span class="spinner"></span> Betöltés…</div></div>`;
  const T = state.tips;
  const top = T.tips.filter(t => !t.parent_id);
  const replies = id => T.tips.filter(t => t.parent_id === id).sort((a, b) => b.stars - a.stars || a.created_at.localeCompare(b.created_at));
  const sorted = [...top].sort(state.tipSort === 'new'
    ? (a, b) => b.created_at.localeCompare(a.created_at)
    : (a, b) => b.stars - a.stars || b.created_at.localeCompare(a.created_at));
  const form = state.me
    ? `<form class="card tip-form" id="tip-form"><label for="tip-body"><b>Oszd meg a tipped</b> <span class="muted small">– mit csinálsz a fűtéssel, ami nálad beválik?</span></label>
        <textarea class="input" id="tip-body" rows="3" maxlength="2000"></textarea>
        <div class="tip-form-foot"><span class="muted small">🔒 Név nélkül jelenik meg – senki nem látja, ki írta.</span><button class="btn btn-primary" type="submit">Közzététel</button></div></form>`
    : `<div class="card tip-login"><div><b>Neked is van bevált módszered?</b><p class="muted small">Tippet írni, válaszolni és csillagozni belépés után tudsz.</p></div>
        <div class="toolbar"><a class="btn btn-primary" href="#/belepes">Belépés</a><a class="btn" href="#/regisztracio">Regisztráció</a></div></div>`;
  const list = sorted.length ? sorted.map((t, i) => {
    const rs = replies(t.id);
    return `<article class="card tip ${i === 0 && state.tipSort === 'top' && t.stars > 0 ? 'tip-top' : ''}" id="tip-${t.id}">
      <div class="tip-main"><div class="tip-content">${tipMeta(t)}<p class="tip-body">${tipBody(t)}</p></div>${starBtn(t)}</div>
      ${rs.length ? `<div class="tip-replies">${rs.map(r => `<div class="tip-reply"><div class="tip-content">${tipMeta(r)}<p class="tip-body">${tipBody(r)}</p></div>${starBtn(r)}</div>`).join('')}</div>` : ''}
      <div class="tip-actions">${state.me ? `<button type="button" class="link-btn" data-reply="${t.id}">↩︎ Válasz${rs.length ? ` (${rs.length})` : ''}</button>` : `<span class="muted small">${rs.length ? `${rs.length} válasz · ` : ''}Válaszolni belépés után tudsz.</span>`}</div>
      <form class="reply-form" data-replyform="${t.id}" hidden><textarea class="input" rows="2" maxlength="2000" placeholder="Válaszod…"></textarea>
        <div class="tip-form-foot"><button type="button" class="btn btn-sm btn-ghost" data-cancelreply>Mégse</button><button class="btn btn-sm btn-primary" type="submit">Válasz küldése</button></div></form>
    </article>`;
  }).join('') : `<div class="card empty"><div class="em-ico">💡</div><h2>Még nincs tipp</h2><p class="muted">Légy te az első, aki megoszt egy bevált fűtési szokást!</p></div>`;
  return `<div class="stack fade-in">${intro}${form}
    <div class="toolbar" style="justify-content:space-between"><div class="chips">
      <button type="button" class="chip" data-tipsort="top" ${state.tipSort === 'top' ? 'aria-current="page"' : ''}>⭐ Legtöbb csillag</button>
      <button type="button" class="chip" data-tipsort="new" ${state.tipSort === 'new' ? 'aria-current="page"' : ''}>🕒 Legújabb</button></div>
      <span class="muted small">${top.length} tipp · ${T.tips.length - top.length} válasz</span></div>
    <div class="stack tips">${list}</div></div>`;
}
async function loadTips(rerender) {
  try {
    const r = await state.api.loadTips();
    state.tips = { tips: r.tips, starred: new Set(r.starred), uid: r.uid };
  } catch (e) { toast(e.message, 'error'); state.tips = state.tips || { tips: [], starred: new Set(), uid: null }; }
  if (rerender && location.hash === '#/tippek') { $('#app').innerHTML = viewTips(); mountTips($('#app')); }
}
function mountTips(root) {
  const form = $('#tip-form', root);
  if (form) form.onsubmit = async e => {
    e.preventDefault(); const ta = $('#tip-body', form); const btn = $('button[type=submit]', form);
    if (ta.value.trim().length < 3) { toast('Írj legalább pár szót.', 'error'); return; }
    btn.disabled = true;
    try { await state.api.addTip(ta.value); state.tipSort = 'new'; toast('Köszönjük a tippet!'); await loadTips(true); } catch (ex) { toast(ex.message, 'error'); btn.disabled = false; }
  };
  $$('[data-tipsort]', root).forEach(b => { b.onclick = () => { state.tipSort = b.dataset.tipsort; $('#app').innerHTML = viewTips(); mountTips($('#app')); }; });
  $$('[data-star]', root).forEach(b => {
    b.onclick = async () => {
      if (!state.me) { toast('A csillagozáshoz lépj be.', 'error'); return; }
      b.disabled = true;
      try { await state.api.toggleStar(b.dataset.star); await loadTips(true); } catch (ex) { toast(ex.message, 'error'); b.disabled = false; }
    };
  });
  $$('[data-reply]', root).forEach(b => {
    b.onclick = () => { const f = $(`[data-replyform="${b.dataset.reply}"]`, root); f.hidden = !f.hidden; if (!f.hidden) $('textarea', f).focus(); };
  });
  $$('[data-replyform]', root).forEach(f => {
    $('[data-cancelreply]', f).onclick = () => { f.hidden = true; };
    f.onsubmit = async e => {
      e.preventDefault(); const ta = $('textarea', f);
      if (ta.value.trim().length < 3) { toast('Írj legalább pár szót.', 'error'); return; }
      try { await state.api.addTip(ta.value, f.dataset.replyform); toast('Válasz elküldve.'); await loadTips(true); } catch (ex) { toast(ex.message, 'error'); }
    };
  });
  $$('[data-deltip]', root).forEach(b => {
    b.onclick = async () => {
      if (!await confirmDialog('Hozzászólás törlése', 'Biztosan törlöd? A tipphez tartozó válaszok is törlődnek.', 'Törlés')) return;
      try { await state.api.deleteTip(b.dataset.deltip); toast('Törölve.'); await loadTips(true); } catch (ex) { toast(ex.message, 'error'); }
    };
  });
}

function viewPrivacy() {
  const org = esc(CFG.organizer || 'a felmérés szervezője');
  return `<div class="stack fade-in"><div class="card prose">
    <div class="eyebrow">Adatvédelem</div><h1>Adatkezelési tájékoztató</h1>
    <p class="lead">Röviden: az adatokat csak a ház fűtésének felméréséhez használjuk, senkinek nem adjuk tovább, és a felmérés végén töröljük.</p>
    <h2>Ki kezeli az adatokat?</h2>
    <p>A felmérést a társasház lakóinak kezdeményezésére ${org} szervezi, önkéntes alapon, nem üzleti céllal. Kérdéssel, kéréssel hozzá fordulhatsz.</p>
    <h2>Milyen adatokat gyűjtünk?</h2>
    <ul><li><b>lakásszám</b> (ebből az emelet), ez az azonosítód;</li><li><b>keresztnév</b>, amit megadsz (becenév is lehet);</li>
      <li><b>fekvés</b>, <b>szobaszám</b>, szobánként a <b>beállított</b> és a <b>mért hőmérséklet</b>, a <b>hőérzet</b> és a mérés időpontja;</li>
      <li>a <b>jelszavad</b>, csak titkosított (hash-elt) formában. Ezt mi sem látjuk;</li>
      <li>ha írsz a <b>Tippek, trükkök</b> oldalra: a tipped, válaszaid szövege és hogy mit csillagoztál. Ezek névtelenül jelennek meg.</li></ul>
    <p>E-mail-címet, telefonszámot, teljes nevet nem kérünk. A lakásszám és a keresztnév a házon belül azonosíthatóvá tehet, ezért kezeljük személyes adatként.</p>
    <h2>Mire használjuk?</h2>
    <p>Kizárólag arra, hogy kiderüljön, mely fekvésű, emeletű és méretű lakásokban tér el a tényleges hőmérséklet a beállítottól, és ezt az összesítést a lakóközösség elé tárjuk. Nem használjuk reklámra, nem adjuk el, nem adjuk át harmadik félnek, és nem kapcsoljuk össze más adatokkal. Fűtési díjak elszámolására vagy bárki elleni eljárásra sem használjuk.</p>
    <h2>Jogalap</h2>
    <p>A te önkéntes hozzájárulásod (GDPR 6. cikk (1) a)), amelyet a regisztrációkor adsz meg. A hozzájárulást bármikor visszavonhatod az adataid törlésével. A visszavonás nem érinti a korábbi kezelés jogszerűségét.</p>
    <h2>Ki látja?</h2>
    <p>A dashboardot és a listákat csak a regisztrált, belépett lakók látják; belépés nélkül az oldalon csak a belépés, a regisztráció és ez a tájékoztató érhető el. Látható: lakásszám, emelet, fekvés, szobaszám, hőmérsékletek, hőérzet. A keresztnév csak a fekvés szerinti lakáslistákban jelenik meg. A Tippek, trükkök oldalon a hozzászólások névtelenek: sem a nevet, sem a lakásszámot nem mutatjuk, és azt sem, ki mit csillagozott.</p>
    <h2>Hol tároljuk?</h2>
    <p>Az adatbázis a Supabase szolgáltatásnál, <b>az Európai Unióban (Írország)</b> található. Az oldalt a GitHub Pages szolgálja ki, amely az adatokat nem tárolja. Az oldal nem használ sütiket vagy követőkódot. A belépés a böngésződ helyi tárhelyén marad meg.</p>
    <h2>Meddig őrizzük?</h2>
    <p>A felmérés lezárásáig, ${esc(CFG.retention || 'legkésőbb a fűtési szezon végéig')}. Utána az összes adatot töröljük. Az összesített, név és lakásszám nélküli eredmények (pl. „az északi lakások átlagosan 1,2 °C-kal hidegebbek”) megmaradhatnak.</p>
    <h2>Milyen jogaid vannak?</h2>
    <ul><li><b>Hozzáférés, helyesbítés:</b> a Saját lakásom oldalon bármikor megnézheted és módosíthatod az adataidat.</li>
      <li><b>Törlés:</b> a Saját lakásom → <b>Adataim törlése</b> gombbal azonnal, véglegesen törölheted az összes adatodat. Ha nem tudsz belépni, kérd a szervezőtől.</li>
      <li><b>Panasz:</b> a Nemzeti Adatvédelmi és Információszabadság Hatóságnál (NAIH, naih.hu).</li></ul>
    <div class="toolbar" style="margin-top:12px"><a class="btn" href="javascript:history.back()">← Vissza</a>${recordCta()}</div>
  </div></div>`;
}
function viewForgot() {
  return `<div class="auth-wrap fade-in">
    <form class="card auth-card form-grid" id="fg-form" novalidate>
      <div><h1>Elfelejtett jelszó</h1><p class="muted">Add meg a lakásszámod és a regisztrációkor kapott <b>helyreállító kódot</b> (pl. K7QM-4XPA), majd válassz új jelszót.</p></div>
      <div class="field"><label for="f-apt">Lakásszám</label><input class="input" id="f-apt" autocomplete="username" placeholder="pl. 504" inputmode="numeric" required></div>
      <div class="field"><label for="f-code">Helyreállító kód</label><input class="input code" id="f-code" autocomplete="one-time-code" placeholder="XXXX-XXXX" maxlength="12" required></div>
      <div class="field"><label for="f-pw">Új jelszó</label><input class="input" id="f-pw" type="password" autocomplete="new-password" minlength="6" required></div>
      <div class="field"><label for="f-pw2">Új jelszó még egyszer</label><input class="input" id="f-pw2" type="password" autocomplete="new-password" minlength="6" required></div>
      <div class="error-text" id="f-err" role="alert"></div>
      <button class="btn btn-primary btn-lg btn-block" type="submit">Új jelszó beállítása</button>
      <div class="auth-links"><a href="#/belepes">Vissza a belépéshez</a></div>
    </form>
    <div class="banner info"><span class="ico">💬</span><div>Ha a helyreállító kódod is elveszett, keresd ${esc(CFG.adminContact || 'a szervezőt')} – ő tud új jelszót beállítani.</div></div></div>`;
}

function mountAuth(root) {
  const busy = (form, on, label) => { const b = $('button[type="submit"]', form); b.disabled = on; if (label) b.textContent = label; };
  const login = $('#login-form', root);
  if (login) login.addEventListener('submit', async e => {
    e.preventDefault();
    const no = normalizeAptNo($('#l-apt').value), pw = $('#l-pw').value, err = $('#l-err');
    err.textContent = '';
    if (!no || !pw) { err.textContent = 'Add meg a lakásszámot és a jelszót.'; return; }
    busy(login, true, 'Belépés…');
    try {
      await state.api.signIn(no, pw);
      state.me = no; state.myName = await state.api.myName(); await reload(); renderAccount();
      toast(`Szia, ${no}!`);
      location.hash = myApt() ? '#/sajat' : '#/szerkesztes';
    } catch (ex) { err.textContent = ex.message; busy(login, false, 'Belépés'); }
  });

  const reg = $('#reg-form', root);
  if (reg) $('#r-apt', reg).addEventListener('input', e => {
    const no = normalizeAptNo(e.target.value);
    $('#r-apt-hint').innerHTML = validAptNo(no) ? `✓ <b>${esc(aptDescr(no))}</b>` : 'Emelet + ajtószám, pl. <b>504</b> = 5. emelet, 04-es ajtó.';
  });
  if (reg) reg.addEventListener('submit', async e => {
    e.preventDefault();
    const no = normalizeAptNo($('#r-apt').value), firstName = $('#r-name').value.trim(), pw = $('#r-pw').value, pw2 = $('#r-pw2').value, err = $('#r-err');
    err.textContent = '';
    if (!validAptNo(no)) { err.textContent = 'A lakásszám csak számjegyekből álljon: emelet + kétjegyű ajtószám, pl. 504.'; return; }
    if (!firstName) { err.textContent = 'Add meg a keresztneved.'; return; }
    if (pw.length < 6) { err.textContent = 'A jelszó legalább 6 karakter legyen.'; return; }
    if (pw !== pw2) { err.textContent = 'A két jelszó nem egyezik.'; return; }
    if (!$('#r-ok').checked) { err.textContent = 'A regisztrációhoz fogadd el az adatkezelési tájékoztatót.'; return; }
    busy(reg, true, 'Regisztráció…');
    try {
      const code = await state.api.signUp(no, pw, firstName);
      state.me = no; state.myName = firstName; renderAccount(); await reload();
      showRecoveryCode(code, () => { location.hash = '#/szerkesztes'; });
    } catch (ex) { err.textContent = ex.message; busy(reg, false, 'Regisztráció'); }
  });

  const fg = $('#fg-form', root);
  if (fg) fg.addEventListener('submit', async e => {
    e.preventDefault();
    const no = normalizeAptNo($('#f-apt').value), code = $('#f-code').value, pw = $('#f-pw').value, pw2 = $('#f-pw2').value, err = $('#f-err');
    err.textContent = '';
    if (!no || !code) { err.textContent = 'Add meg a lakásszámot és a helyreállító kódot.'; return; }
    if (pw.length < 6) { err.textContent = 'Az új jelszó legalább 6 karakter legyen.'; return; }
    if (pw !== pw2) { err.textContent = 'A két jelszó nem egyezik.'; return; }
    busy(fg, true, 'Mentés…');
    try {
      const newCode = await state.api.resetPassword(no, code, pw);
      await state.api.signIn(no, pw);
      state.me = no; state.myName = await state.api.myName(); await reload(); renderAccount();
      toast('Az új jelszavad beállítva.');
      showRecoveryCode(newCode, () => { location.hash = '#/sajat'; });
    } catch (ex) { err.textContent = ex.message; busy(fg, false, 'Új jelszó beállítása'); }
  });
}

function mountAccountButtons(root) {
  const pw = $('#btn-pw', root);
  if (pw) pw.onclick = () => openDialog(`<h2>Jelszó módosítása</h2>
      <div class="field"><label for="np1">Új jelszó</label><input class="input" id="np1" type="password" autocomplete="new-password" minlength="6"></div>
      <div class="field"><label for="np2">Új jelszó még egyszer</label><input class="input" id="np2" type="password" autocomplete="new-password" minlength="6"></div>
      <div class="error-text" id="np-err"></div>
      <div class="dlg-actions"><button class="btn" id="np-cancel">Mégse</button><button class="btn btn-primary" id="np-save">Mentés</button></div>`, d => {
    $('#np-cancel', d).onclick = closeDialog;
    $('#np-save', d).onclick = async () => {
      const a = $('#np1', d).value, b = $('#np2', d).value, err = $('#np-err', d);
      if (a.length < 6) { err.textContent = 'Legalább 6 karakter.'; return; }
      if (a !== b) { err.textContent = 'A két jelszó nem egyezik.'; return; }
      try { await state.api.changePassword(a); closeDialog(); toast('Jelszó módosítva.'); } catch (ex) { err.textContent = ex.message; }
    };
  });
  const code = $('#btn-code', root);
  if (code) code.onclick = async () => {
    const ok = await confirmDialog('Új helyreállító kód', 'A régi kódod érvényét veszti, és kapsz egy újat. Folytatod?', 'Új kód kérése');
    if (!ok) return;
    try { showRecoveryCode(await state.api.newRecoveryCode()); } catch (ex) { toast(ex.message, 'error'); }
  };
  const out = $('#btn-logout', root);
  if (out) out.onclick = logout;
  const del = $('#btn-delete', root);
  if (del) del.onclick = () => openDialog(`<h2>🗑️ Adataim törlése</h2>
      <p class="muted">Véglegesen törlődik a regisztrációd (lakás <b>${esc(state.me)}</b>), a keresztneved és az összes mért adatod. Ez nem vonható vissza; később újra regisztrálhatsz.</p>
      <div class="field"><label for="del-no">A megerősítéshez írd be a lakásszámod</label><input class="input" id="del-no" inputmode="numeric" autocomplete="off"></div>
      <div class="error-text" id="del-err"></div>
      <div class="dlg-actions"><button class="btn" id="del-cancel">Mégse</button><button class="btn btn-danger" id="del-ok">Végleges törlés</button></div>`, d => {
    $('#del-cancel', d).onclick = closeDialog;
    $('#del-ok', d).onclick = async () => {
      const err = $('#del-err', d);
      if (normalizeAptNo($('#del-no', d).value) !== state.me) { err.textContent = 'A lakásszám nem egyezik.'; return; }
      try {
        await state.api.deleteMe();
        closeDialog(); state.me = null; state.myName = ''; renderAccount(); await reload();
        toast('Az adataidat töröltük.'); location.hash = '#/'; route();
      } catch (ex) { err.textContent = ex.message; }
    };
  });
}

async function logout() {
  await state.api.signOut();
  state.me = null; renderAccount(); await reload();
  toast('Kiléptél.');
  location.hash = '#/';
  route();
}

// ---------------------------------------------------------------------
// Megosztás: link + QR-kód (letöltés, nyomtatható plakát)
// ---------------------------------------------------------------------
const shareUrl = () => CFG.publicUrl || (location.origin + location.pathname);
function makeQr(text) {
  const qr = window.qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr;
}
function qrSvg(text, px = 240) {
  const svg = makeQr(text).createSvgTag({ cellSize: 8, margin: 2, scalable: true });
  return svg.replace('<svg ', `<svg width="${px}" height="${px}" role="img" aria-label="QR-kód az oldal linkjével" `);
}
function qrPngDataUrl(text, size = 1024) {
  const qr = makeQr(text), n = qr.getModuleCount(), margin = 4, cell = Math.floor(size / (n + margin * 2));
  const c = document.createElement('canvas');
  c.width = c.height = cell * (n + margin * 2);
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#000';
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (qr.isDark(r, k)) g.fillRect((k + margin) * cell, (r + margin) * cell, cell, cell);
  return c.toDataURL('image/png');
}
// Névjegykártya méretű (85×55 mm) kártyák, A4-en 2×5 darab, vágójelekkel – postaládába, hirdetőre.
function printCards() {
  const url = shareUrl();
  const w = window.open('', '_blank');
  if (!w) { toast('A böngésző letiltotta az új ablakot.', 'error'); return; }
  const card = `<div class="card"><div class="qr">${qrSvg(url, 120)}</div><div class="txt">
      <b>🌡️ Fűtés-felmérés</b>
      <p>Más a termosztát, mint a szoba hőmérséklete? Mérjük fel közösen!</p>
      <p class="s">Olvasd be, regisztrálj a lakásszámoddal (pl. 504), és add meg szobánként a beállított és a mért értéket.</p>
    </div></div>`;
  w.document.write(`<!doctype html><html lang="hu"><head><meta charset="utf-8"><title>Fűtés-felmérés – kártyák</title>
    <style>
      @page { size: A4; margin: 10mm; }
      * { box-sizing: border-box; }
      body { margin: 0; font-family: Manrope, system-ui, sans-serif; color: #0f172a; background: #fff; }
      .sheet { display: grid; grid-template-columns: repeat(2, 85mm); grid-auto-rows: 55mm; justify-content: center; }
      .card { width: 85mm; height: 55mm; border: 0.2mm dashed #94a3b8; padding: 4mm; display: flex; gap: 3.5mm; align-items: center; break-inside: avoid; }
      .qr svg { width: 32mm; height: 32mm; display: block; }
      .txt { min-width: 0; }
      .txt b { font-size: 12.5pt; display: block; margin-bottom: 1.5mm; }
      .txt p { margin: 0 0 1.5mm; font-size: 8.5pt; line-height: 1.3; }
      .txt p.s { font-size: 7pt; color: #475569; }
      .hint { text-align: center; font-size: 9pt; color: #64748b; margin: 0 0 4mm; }
      @media print { .hint { display: none; } }
    </style></head><body>
    <p class="hint">Névjegykártya méret (85×55 mm) – a szaggatott vonal mentén vágd szét.</p>
    <div class="sheet">${card.repeat(10)}</div>
    <script>window.onload=()=>setTimeout(()=>window.print(),300)<\/script></body></html>`);
  w.document.close();
}
function openShare() {
  const url = shareUrl();
  if (!window.qrcode) { toast('A QR-kód most nem érhető el.', 'error'); return; }
  openDialog(`<h2>📱 Oszd meg a szomszédokkal</h2>
    <p class="muted">Olvassák be a QR-kódot a telefonjukkal, vagy küldd el nekik a linket.</p>
    <div class="qr-box">${qrSvg(url, 160)}</div>
    <div class="share-url mono">${esc(url)}</div>
    <div class="toolbar" style="justify-content:center">
      <button class="btn btn-sm" id="sh-copy">🔗 Link másolása</button>
      <button class="btn btn-sm" id="sh-png">⬇️ QR-kód letöltése</button>
      <button class="btn btn-sm" id="sh-print">🖨️ Kártyák nyomtatása</button>
    </div>
    <div class="dlg-actions"><button class="btn btn-primary" id="sh-close">Bezárás</button></div>`, d => {
    $('#sh-close', d).onclick = closeDialog;
    $('#sh-copy', d).onclick = async () => { try { await navigator.clipboard.writeText(url); toast('Link a vágólapon.'); } catch { toast('Nem sikerült másolni.', 'error'); } };
    $('#sh-png', d).onclick = () => { const a = document.createElement('a'); a.href = qrPngDataUrl(url); a.download = 'futes-felmeres-qr.png'; a.click(); };
    $('#sh-print', d).onclick = printCards;
  });
}

// ---------------------------------------------------------------------
// Fejléc, navigáció, router
// ---------------------------------------------------------------------
function renderAccount() {
  const share = `<button class="btn btn-sm btn-ghost" id="hdr-share" title="Megosztás QR-kóddal" aria-label="Megosztás QR-kóddal">📱<span class="hide-sm"> Megosztás</span></button>`;
  $('#account').innerHTML = share + (state.me
    ? `<a class="chip-apt" href="#/sajat" title="Saját lakásom">${esc(state.me)}</a><button class="btn btn-sm btn-ghost" id="hdr-logout">Kilépés</button>`
    : `<a class="btn btn-sm" href="#/belepes">Belépés</a>`);
  const b = $('#hdr-logout'); if (b) b.onclick = logout;
  $('#hdr-share').onclick = openShare;
}
function renderTabs(current) {
  $('#tabs').hidden = !state.me;
  if (!state.me) { $('#tabs').innerHTML = ''; return; }
  const tabs = [
    ['#/', 'Összesítő', ''],
    ...ORI_ORDER.map(o => [`#/fekves/${ORI[o].slug}`, ORI[o].name, `<span class="dot" style="background:var(--ori-${o})"></span>`]),
    ['#/szobaszam', 'Szobaszám szerint', '🛏️'],
    ['#/lista', 'Lista', '📋'],
    ['#/tippek', 'Tippek, trükkök', '💡'],
    ['#/sajat', 'Saját lakásom', '🏠'],
  ];
  $('#tabs').innerHTML = tabs.map(([h, l, ico]) => `<a class="tab" href="${h}" ${h === current ? 'aria-current="page"' : ''}>${ico}${l}</a>`).join('');
  const cur = $('.tab[aria-current]'); if (cur) cur.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function route() {
  const h = location.hash || '#/';
  const app = $('#app');
  let html = '', tab = '#/';
  const PUBLIC = ['#/belepes', '#/regisztracio', '#/elfelejtett', '#/adatkezeles'];
  if (!state.me && !state.loadError && !PUBLIC.includes(h)) {
    renderTabs(null); app.innerHTML = viewGate(); window.scrollTo({ top: 0 });
    if (h !== '#/') history.replaceState(null, '', location.pathname + location.search + '#/');
    return;
  }
  if (state.loadError && !['#/belepes', '#/regisztracio', '#/elfelejtett', '#/adatkezeles'].includes(h)) {
    html = `<div class="card empty"><div class="em-ico">⚠️</div><h2>Nem sikerült betölteni az adatokat</h2><p class="muted">${esc(state.loadError)}</p>
      <button class="btn btn-primary" onclick="location.reload()">Újrapróbálom</button></div>`;
  } else if (h.startsWith('#/fekves/')) {
    const o = oriBySlug[h.split('/')[2]];
    if (o) { html = viewOrientation(o); tab = h; } else html = viewOverview();
  } else if (h.startsWith('#/szobaszam')) { html = viewRoomCounts(oriBySlug[h.split('/')[2]]); tab = '#/szobaszam'; }
  else if (h.startsWith('#/lista')) { html = viewList(oriBySlug[h.split('/')[2]]); tab = '#/lista'; }
  else if (h === '#/sajat') { html = viewMine(); tab = h; }
  else if (h === '#/szerkesztes') { html = viewEdit(); tab = '#/sajat'; }
  else if (h === '#/belepes') { if (state.me) { location.hash = '#/sajat'; return; } html = viewLogin(); tab = '#/sajat'; }
  else if (h === '#/regisztracio') { if (state.me) { location.hash = '#/sajat'; return; } html = viewRegister(); tab = '#/sajat'; }
  else if (h === '#/elfelejtett') { html = viewForgot(); tab = '#/sajat'; }
  else if (h === '#/adatkezeles') { html = viewPrivacy(); tab = ''; }
  else if (h === '#/tippek') { html = viewTips(); tab = h; loadTips(true); }
  else html = viewOverview();
  if (!html) return;
  renderTabs(tab);
  app.innerHTML = html;
  window.scrollTo({ top: 0 });

  animateNumbers(app); animateBars(app);
  mountEdit(app); mountAuth(app); mountAccountButtons(app); mountTips(app);
  $$('[data-share]', app).forEach(el => { el.onclick = openShare; });
  $$('[data-href]', app).forEach(el => {
    const go = () => { location.hash = el.dataset.href; };
    el.addEventListener('click', go);
    el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
  });
}

async function init() {
  if (DEMO) {
    $('#demo-banner').innerHTML = `<div class="banner demo info"><span>🧪 <b>Bemutató mód</b> – mintaadatokkal. A regisztráció és a mentés csak ebben a böngészőben tárolódik.</span></div>`;
  }
  try {
    state.api = DEMO ? demoBackend() : await supabaseBackend();
    state.me = await state.api.currentApt();
    state.myName = state.me ? await state.api.myName() : '';
  } catch (e) {
    state.loadError = translateError(e);
  }
  renderAccount();
  if (state.api) await reload();
  window.addEventListener('hashchange', route);
  route();
}

init();
