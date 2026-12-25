// Partypost – minimaler Server ohne Abhängigkeiten (nur Node >= 18)
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const ADMIN_KEY = process.env.ADMIN_KEY || '';
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data.json');
const SEED_FILE = path.join(__dirname, 'seed.json'); // optionales Backup, mit dem der Server immer startet
const MAX_LEN = 280;        // maximale Zeichenzahl pro Beitrag
const MAX_POSTS = 1000;     // Obergrenze insgesamt
const COOLDOWN_MS = 4000;   // Mindestabstand pro Gerät/IP (Beiträge)
const COOLDOWN_ENTRY_MS = 3000;  // Mindestabstand pro Gerät/IP (Einträge und Kommentare)
const MAX_USER_COMMENT = 100;    // Zeichen pro Gästekommentar
const MAX_USER_COMMENTS = 10;    // Gästekommentare pro Beitrag
const BOOT = crypto.randomBytes(4).toString('hex'); // ändert sich bei jedem Serverstart

const DEFAULT_SETTINGS = { ticker: true };
// Teams: vier feste Plätze, Namen und Punkte werden in data.json mitgespeichert
const TEAMS = 4;
const MAX_SCORE_LOG = 30;
const DEFAULT_TEAM_NAMES = ['Ritterorden', 'Drachenhorde', 'Hexenzirkel', 'Gauklertruppe'];
// Standard-Quests: erscheinen auf /team, abgehakt sind sie für alle Teams weg
const DEFAULT_QUESTS = [
  { title: 'Das Heldenpanorama', desc: 'Fotografiert euer gesamtes Heer: mindestens 10 Teammitglieder in einem Bild.', points: 15 },
  { title: 'Drache wider Ritter', desc: 'Filmt oder fotografiert den epischen Kampf zweier verkleideter Gäste: Drache gegen Ritter.', points: 10 },
  { title: 'Ballade der Menge', desc: 'Dichtet eine 2-Zeilen-Ballade über euer Team und singt sie mindestens 5 Leuten vor.', points: 10 },
  { title: 'Der Alchemistentrank', desc: 'Wählt 3 Zutaten, fragt eine KI, was man daraus mixen kann – und probiert den Trank. Filmt den Moment der Wahrheit!', points: 10 },
  { title: 'Des Barden Gunst', desc: 'Mixt einem fremden Gast einen Drink und serviert ihn mit höfischer Verbeugung.', points: 5 },
  { title: 'Bruderkuss des Reiches', desc: 'Umarmt drei Gäste herzlich.', points: 5 },
  { title: 'Die Tafelrunde versorgen', desc: 'Holt drei Leuten etwas zu essen oder zu trinken.', points: 5 },
  { title: 'Die Chronik des Schlosses', desc: 'Verewigt euer Team im Gästebuch.', points: 5 },
  { title: 'Reiter über den Rücken', desc: 'Findet 3 Mitspieler und hüpft gegenseitig über eure Rücken.', points: 5 },
  { title: 'Ritterprobe des Eisens', desc: 'Macht 10 Kniebeugen in voller Rüstung – Jacke, Kissen oder Decke zählen als Rüstung.', points: 3 }
];
function defaultQuests() {
  return DEFAULT_QUESTS.map(q => ({ id: newId(), title: q.title, desc: q.desc, points: q.points, status: 'open', doneBy: '', t: Date.now() }));
}

function clean1(s, max) { return [...String(s == null ? '' : s).replace(/\s+/g, ' ').trim()].slice(0, max).join(''); }
function cleanSettings(d, base) {
  d = d && typeof d === 'object' ? d : {};
  base = base || DEFAULT_SETTINGS;
  const b = k => (d[k] === undefined ? !!base[k] : !!d[k]);
  return { ticker: b('ticker') };
}
function validate(raw) {
  const text = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!text) return { error: 'Der Beitrag ist leer.' };
  if ([...text].length > MAX_LEN) return { error: `Maximal ${MAX_LEN} Zeichen.` };
  return { text };
}
function validateShort(raw, max) {
  const text = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!text) return { error: 'Bitte etwas eingeben.' };
  if ([...text].length > max) return { error: `Maximal ${max} Zeichen.` };
  return { text };
}
function newId() { return crypto.randomBytes(6).toString('hex'); }
// Zufälliger Einlöse-Code, ohne leicht verwechselbare Zeichen (O/0, I/1)
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode() {
  let s = '';
  for (let i = 0; i < 6; i++) s += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
  return s.slice(0, 3) + '-' + s.slice(3);
}
function normalizeState(d) {
  if (Array.isArray(d)) d = { posts: d };   // altes Format: nur eine Liste von Beiträgen
  d = d && typeof d === 'object' ? d : {};
  const ids = new Set(), posts = [];
  for (const x of Array.isArray(d.posts) ? d.posts : []) {
    const v = validate(x && x.text);
    if (v.error) continue;
    let id = String(x.id || '');
    if (!/^[a-f0-9]{4,32}$/.test(id) || ids.has(id)) id = newId();
    ids.add(id);
    const cids = new Set(), comments = [];
    for (const c of Array.isArray(x.comments) ? x.comments : []) {
      const text = clean1(c && c.text, MAX_USER_COMMENT);
      if (!text) continue;
      let cid = String(c.id || '');
      if (!/^[a-f0-9]{4,32}$/.test(cid) || cids.has(cid)) cid = newId();
      cids.add(cid);
      comments.push({ id: cid, text, t: Number(c.t) || Date.now() });
      if (comments.length >= MAX_USER_COMMENTS) break;
    }
    const team = typeof x.team === 'string' && /^t[1-4]$/.test(x.team) ? x.team : '';
    posts.push({ id, text: v.text, team, t: Number(x.t) || Date.now(), comments });
    if (posts.length >= MAX_POSTS) break;
  }
  const out = { posts, settings: cleanSettings(d.settings) };
  // Teams: fehlende Plätze mit Standardnamen füllen, Punkte auf sinnvollen Bereich begrenzen
  const inTeams = Array.isArray(d.teams) ? d.teams : [];
  out.teams = [];
  for (let i = 0; i < TEAMS; i++) {
    const x = inTeams.find(y => y && y.id === 't' + (i + 1)) || {};
    const pts = Math.round(Number(x.points));
    out.teams.push({ id: 't' + (i + 1), name: clean1(x.name, 30) || DEFAULT_TEAM_NAMES[i],
                     points: Number.isFinite(pts) ? Math.max(-9999, Math.min(9999, pts)) : 0 });
  }
  // Punkte-Chronik: zuletzt vergebene Aufgaben, damit die Moderation nachvollziehen kann, wofür es Punkte gab
  out.scores = [];
  for (const e of (Array.isArray(d.scores) ? d.scores : []).slice(-MAX_SCORE_LOG)) {
    const delta = Math.round(Number(e && e.delta));
    if (!out.teams.some(tm => tm.id === (e && e.team)) || !Number.isFinite(delta) || !delta) continue;
    out.scores.push({ team: e.team, delta, reason: clean1(e.reason, 80), t: Number(e.t) || Date.now() });
  }
  // Quests: gespeicherte übernehmen, sonst die Standard-Aufgaben
  out.quests = Array.isArray(d.quests) ? [] : defaultQuests();
  for (const q of (Array.isArray(d.quests) ? d.quests : []).slice(0, 60)) {
    const title = clean1(q && q.title, 80);
    if (!title) continue;
    const pts = Math.round(Number(q && q.points));
    out.quests.push({
      id: /^[a-f0-9]{4,32}$/.test(String(q.id || '')) ? q.id : newId(),
      title, desc: clean1(q.desc, 200), points: Number.isFinite(pts) ? Math.max(0, pts) : 0,
      status: q.status === 'done' ? 'done' : 'open',
      doneBy: out.teams.some(tm => tm.id === q.doneBy) ? q.doneBy : '',
      t: Number(q.t) || Date.now()
    });
  }
  // Einlöse-Codes: einmal gültig, eingelöst vom ersten Team
  out.codes = [];
  for (const c of (Array.isArray(d.codes) ? d.codes : []).slice(0, 200)) {
    const code = clean1(c && c.code, 20).toUpperCase().replace(/\s+/g, '');
    if (!code) continue;
    const pts = Math.round(Number(c && c.points));
    out.codes.push({
      id: /^[a-f0-9]{4,32}$/.test(String(c.id || '')) ? c.id : newId(),
      code, points: Number.isFinite(pts) ? Math.max(0, pts) : 0, reason: clean1(c.reason, 80),
      usedBy: out.teams.some(tm => tm.id === c.usedBy) ? c.usedBy : '', usedAt: Number(c.usedAt) || 0
    });
  }
  return out;
}

function load() {
  for (const f of [DATA_FILE, SEED_FILE]) {
    try { return normalizeState(JSON.parse(fs.readFileSync(f, 'utf8'))); } catch {}
  }
  return normalizeState({});
}
let S = load();
function save() { try { fs.writeFileSync(DATA_FILE, JSON.stringify(S)); } catch (e) { console.error(e.message); } }

const lastPost = new Map(), lastEntry = new Map();
function clientIp(req) { return (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim(); }
const pages = { '/': 'index.html', '/show': 'show.html', '/admin': 'admin.html', '/extras': 'extras.html', '/team': 'team.html' };

function send(res, code, body, type = 'application/json; charset=utf-8', extra = {}) {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Boot': BOOT, ...extra });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}
function isAdmin(url) { return ADMIN_KEY && url.searchParams.get('key') === ADMIN_KEY; }
function readJson(req, cb, limit = 8192) {
  let raw = '';
  req.on('data', c => { raw += c; if (raw.length > limit) req.destroy(); });
  req.on('end', () => { let d = {}; try { d = JSON.parse(raw); } catch {} cb(d); });
}

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;

  if (req.method === 'GET' && pages[p]) {
    for (const dir of [path.join(__dirname, 'public'), __dirname]) {
      try {
        return send(res, 200, fs.readFileSync(path.join(dir, pages[p]), 'utf8'), 'text/html; charset=utf-8');
      } catch {}
    }
    return send(res, 500, 'Datei ' + pages[p] + ' fehlt im Repo (Ordner public oder neben server.js).', 'text/plain; charset=utf-8');
  }

  // Alles, was Anzeige und Moderation brauchen: Beiträge (chronologisch), Einstellungen, Listen
  if (p === '/api/state' && req.method === 'GET') {
    return send(res, 200, {
      posts: S.posts.map(({ id, text, comments }) => ({ id, text, comments: comments.map(c => ({ id: c.id, text: c.text })) })),
      settings: S.settings, teams: S.teams.map(({ id, name, points }) => ({ id, name, points })), scores: S.scores,
      qdone: S.quests.filter(q => q.status === 'done').map(({ id, title, points, doneBy, t }) => ({ id, title, points, doneBy, t }))
    });
  }
  if (p === '/api/posts' && req.method === 'GET') {
    return send(res, 200, S.posts.map(({ id, text, team }) => ({ id, text, team })));
  }

  if (p === '/api/posts' && req.method === 'POST') {
    const ip = clientIp(req);
    const now = Date.now();
    if (now - (lastPost.get(ip) || 0) < COOLDOWN_MS) return send(res, 429, { error: 'Kurz warten, dann nochmal.' });
    return readJson(req, d => {
      const v = validate(d.text);
      if (v.error) return send(res, 400, { error: v.error });
      if (S.posts.length >= MAX_POSTS) return send(res, 507, { error: 'Die Wand ist voll.' });
      lastPost.set(ip, now);
      const team = typeof d.team === 'string' && /^t[1-4]$/.test(d.team) ? d.team : '';
      S.posts.push({ id: newId(), text: v.text, team, t: now, comments: [] });
      save();
      send(res, 201, { ok: true });
    });
  }

  const one = p.match(/^\/api\/posts\/([a-f0-9]+)$/);
  if (one && req.method === 'DELETE') {
    if (!isAdmin(url)) return send(res, 403, { error: 'Kein Zugriff.' });
    S.posts = S.posts.filter(x => x.id !== one[1]);
    save();
    return send(res, 200, { ok: true });
  }
  if (one && req.method === 'PUT') {
    if (!isAdmin(url)) return send(res, 403, { error: 'Kein Zugriff.' });
    return readJson(req, d => {
      const v = validate(d.text);
      if (v.error) return send(res, 400, { error: v.error });
      const post = S.posts.find(x => x.id === one[1]);
      if (!post) return send(res, 404, { error: 'Beitrag nicht gefunden.' });
      post.text = v.text;
      if (d.team !== undefined) post.team = typeof d.team === 'string' && /^t[1-4]$/.test(d.team) ? d.team : '';
      save();
      send(res, 200, { ok: true });
    });
  }

  if (p === '/api/settings' && req.method === 'PUT') {
    if (!isAdmin(url)) return send(res, 403, { error: 'Kein Zugriff.' });
    return readJson(req, d => {
      S.settings = cleanSettings(d, S.settings);
      save();
      send(res, 200, { ok: true, settings: S.settings });
    });
  }

  // Gästekommentar zu einem bestimmten Beitrag
  const cm = p.match(/^\/api\/posts\/([a-f0-9]+)\/comments$/);
  if (cm && req.method === 'POST') {
    const ip = clientIp(req), now = Date.now();
    if (now - (lastEntry.get(ip) || 0) < COOLDOWN_ENTRY_MS) return send(res, 429, { error: 'Kurz warten, dann nochmal.' });
    return readJson(req, d => {
      const v = validateShort(d.text, MAX_USER_COMMENT);
      if (v.error) return send(res, 400, { error: v.error });
      const post = S.posts.find(x => x.id === cm[1]);
      if (!post) return send(res, 404, { error: 'Beitrag nicht gefunden.' });
      if (post.comments.length >= MAX_USER_COMMENTS) return send(res, 507, { error: 'Hier sind schon genug Kommentare.' });
      lastEntry.set(ip, now);
      post.comments.push({ id: newId(), text: v.text, t: now });
      save();
      send(res, 201, { ok: true });
    });
  }
  const cd = p.match(/^\/api\/posts\/([a-f0-9]+)\/comments\/([a-f0-9]+)$/);
  if (cd && req.method === 'DELETE') {
    if (!isAdmin(url)) return send(res, 403, { error: 'Kein Zugriff.' });
    const post = S.posts.find(x => x.id === cd[1]);
    if (post) { post.comments = post.comments.filter(c => c.id !== cd[2]); save(); }
    return send(res, 200, { ok: true });
  }

  // Teams & Punkte: Punkte vergeben (mit Chronik), Namen/Punkte setzen, Chronik löschen
  if (p === '/api/scores' && req.method === 'POST') {
    if (!isAdmin(url)) return send(res, 403, { error: 'Kein Zugriff.' });
    return readJson(req, d => {
      const team = S.teams.find(t => t.id === d.team);
      if (!team) return send(res, 404, { error: 'Team nicht gefunden.' });
      const delta = Math.round(Number(d.delta));
      if (!Number.isFinite(delta) || !delta) return send(res, 400, { error: 'Bitte eine Punktzahl angeben.' });
      team.points = Math.max(-9999, Math.min(9999, team.points + delta));
      S.scores.push({ team: team.id, delta, reason: clean1(d.reason, 80), t: Date.now() });
      if (S.scores.length > MAX_SCORE_LOG) S.scores.splice(0, S.scores.length - MAX_SCORE_LOG);
      save();
      send(res, 200, { ok: true, teams: S.teams.map(({ id, name, points }) => ({ id, name, points })), scores: S.scores });
    });
  }
  if (p === '/api/scores' && req.method === 'DELETE') {
    if (!isAdmin(url)) return send(res, 403, { error: 'Kein Zugriff.' });
    S.scores = [];
    save();
    return send(res, 200, { ok: true, scores: S.scores });
  }
  if (p === '/api/teams' && req.method === 'PUT') {
    if (!isAdmin(url)) return send(res, 403, { error: 'Kein Zugriff.' });
    return readJson(req, d => {
      const inT = Array.isArray(d.teams) ? d.teams : [];
      for (const t of S.teams) {
        const x = inT.find(y => y && y.id === t.id);
        if (!x) continue;
        const name = clean1(x.name, 30);
        if (name) t.name = name;
        const pts = Math.round(Number(x.points));
        if (Number.isFinite(pts)) t.points = Math.max(-9999, Math.min(9999, pts));
      }
      save();
      send(res, 200, { ok: true, teams: S.teams.map(({ id, name, points }) => ({ id, name, points })) });
    });
  }

  // Quests (öffentlich): Teams sehen Aufgaben auf /team; anlegen/löschen nur in der Moderation
  if (p === '/api/quests' && req.method === 'GET') {
    return send(res, 200, {
      quests: S.quests.map(({ id, title, desc, points, status, doneBy }) => ({ id, title, desc, points, status, doneBy })),
      teams: S.teams.map(({ id, name, points }) => ({ id, name, points }))
    });
  }
  if (p === '/api/quests' && req.method === 'POST') {
    if (!isAdmin(url)) return send(res, 403, { error: 'Kein Zugriff.' });
    return readJson(req, d => {
      const title = clean1(d.title, 80);
      if (!title) return send(res, 400, { error: 'Bitte einen Titel angeben.' });
      if (S.quests.length >= 50) return send(res, 507, { error: 'Zu viele Quests.' });
      const pts = Math.round(Number(d.points));
      S.quests.push({ id: newId(), title, desc: clean1(d.desc, 200), points: Number.isFinite(pts) ? Math.max(0, pts) : 0,
                      status: 'open', doneBy: '', t: Date.now() });
      save();
      send(res, 201, { ok: true, quests: S.quests });
    });
  }
  if (p === '/api/quests/reset' && req.method === 'POST') {
    if (!isAdmin(url)) return send(res, 403, { error: 'Kein Zugriff.' });
    S.quests = defaultQuests();
    save();
    return send(res, 200, { ok: true, quests: S.quests });
  }
  const qd = p.match(/^\/api\/quests\/([a-f0-9]+)$/);
  if (qd && req.method === 'DELETE') {
    if (!isAdmin(url)) return send(res, 403, { error: 'Kein Zugriff.' });
    S.quests = S.quests.filter(x => x.id !== qd[1]);
    save();
    return send(res, 200, { ok: true, quests: S.quests });
  }

  // Punkte-Codes: erzeugen, einsehen und löschen nur in der Moderation
  if (p === '/api/codes' && req.method === 'GET') {
    if (!isAdmin(url)) return send(res, 403, { error: 'Kein Zugriff.' });
    return send(res, 200, { ok: true, codes: S.codes });
  }
  if (p === '/api/codes' && req.method === 'POST') {
    if (!isAdmin(url)) return send(res, 403, { error: 'Kein Zugriff.' });
    return readJson(req, d => {
      const count = Math.min(20, Math.max(1, Math.round(Number(d.count)) || 1));
      const pts = Math.round(Number(d.points));
      if (!Number.isFinite(pts) || !pts) return send(res, 400, { error: 'Bitte eine Punktzahl angeben.' });
      const made = [];
      for (let i = 0; i < count && S.codes.length < 200; i++) {
        let code;
        do { code = newCode(); } while (S.codes.some(x => x.code === code));
        const entry = { id: newId(), code, points: Math.min(9999, pts), reason: clean1(d.reason, 80), usedBy: '', usedAt: 0 };
        S.codes.push(entry); made.push(entry.code);
      }
      save();
      send(res, 201, { ok: true, codes: S.codes, count: made.length, made });
    });
  }
  const cdd = p.match(/^\/api\/codes\/([a-f0-9]+)$/);
  if (cdd && req.method === 'DELETE') {
    if (!isAdmin(url)) return send(res, 403, { error: 'Kein Zugriff.' });
    S.codes = S.codes.filter(x => x.id !== cdd[1]);
    save();
    return send(res, 200, { ok: true, codes: S.codes });
  }

  // Team-Aktionen auf /team: Quest annehmen/abschließen, Punkte-Code einlösen
  if (p === '/api/team' && req.method === 'POST') {
    const ip = clientIp(req), now = Date.now();
    if (now - (lastEntry.get(ip) || 0) < COOLDOWN_ENTRY_MS) return send(res, 429, { error: 'Kurz warten, dann nochmal.' });
    return readJson(req, d => {
      const team = S.teams.find(t => t.id === d.team);
      if (!team) return send(res, 403, { error: 'Wählt zuerst euer Team aus.' });
      if (d.kind === 'complete') {
        const q = S.quests.find(x => x.id === d.questId);
        if (!q) return send(res, 404, { error: 'Quest nicht gefunden.' });
        if (q.status !== 'open') return send(res, 409, { error: 'Diese Quest hat schon ein anderes Team erfüllt.' });
        lastEntry.set(ip, now);
        q.status = 'done'; q.doneBy = team.id; q.t = now;
        team.points = Math.max(-9999, Math.min(9999, team.points + q.points));
        S.scores.push({ team: team.id, delta: q.points, reason: 'Quest erfüllt: ' + q.title, t: Date.now() });
        if (S.scores.length > MAX_SCORE_LOG) S.scores.splice(0, S.scores.length - MAX_SCORE_LOG);
        save();
        return send(res, 200, { ok: true, points: team.points });
      }
      if (d.kind === 'redeem') {
        const rc = String(d.reward || '').trim().toUpperCase().replace(/\s+/g, '');
        const c = rc && S.codes.find(x => x.code === rc && !x.usedBy);
        if (!c) return send(res, 404, { error: 'Dieser Code ist unbekannt oder schon benutzt.' });
        lastEntry.set(ip, now);
        c.usedBy = team.id; c.usedAt = Date.now();
        team.points = Math.max(-9999, Math.min(9999, team.points + c.points));
        S.scores.push({ team: team.id, delta: c.points, reason: c.reason || 'Geheimcode eingelöst', t: Date.now() });
        if (S.scores.length > MAX_SCORE_LOG) S.scores.splice(0, S.scores.length - MAX_SCORE_LOG);
        save();
        return send(res, 200, { ok: true, points: team.points });
      }
      return send(res, 400, { error: 'Unbekannte Aktion.' });
    });
  }

  // Dauerhafte Sicherung: alles als Datei herunterladen / wieder einspielen
  if (p === '/api/backup' && req.method === 'GET') {
    if (!isAdmin(url)) return send(res, 403, { error: 'Kein Zugriff.' });
    const day = new Date().toISOString().slice(0, 10);
    return send(res, 200, JSON.stringify({ app: 'partypost', saved: new Date().toISOString(), ...S }, null, 1),
      'application/json; charset=utf-8', { 'Content-Disposition': `attachment; filename="partypost-backup-${day}.json"` });
  }
  if (p === '/api/restore' && req.method === 'POST') {
    if (!isAdmin(url)) return send(res, 403, { error: 'Kein Zugriff.' });
    return readJson(req, d => {
      if (!d || typeof d !== 'object' || !(Array.isArray(d) || Array.isArray(d.posts))) {
        return send(res, 400, { error: 'Das sieht nicht nach einem Partypost-Backup aus.' });
      }
      S = normalizeState(d);
      save();
      send(res, 200, { ok: true, posts: S.posts.length });
    }, 3000000);
  }

  send(res, 404, { error: 'Nicht gefunden.' });
}).listen(PORT, () => console.log('Partypost läuft auf Port ' + PORT));
