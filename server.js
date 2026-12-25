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

const DEFAULT_SETTINGS = { ticker: true, intros: true, authors: true, reactions: true, scoreboard: true };
// Teams: vier feste Plätze, Namen und Punkte werden in data.json mitgespeichert
const TEAMS = 4;
const MAX_SCORE_LOG = 30;
const DEFAULT_TEAM_NAMES = ['Ritterorden', 'Drachenhorde', 'Hexenzirkel', 'Gauklertruppe'];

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
const pages = { '/': 'index.html', '/show': 'show.html', '/admin': 'admin.html', '/extras': 'extras.html' };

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
      settings: S.settings, teams: S.teams, scores: S.scores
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
      send(res, 200, { ok: true, teams: S.teams, scores: S.scores });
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
      send(res, 200, { ok: true, teams: S.teams });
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
