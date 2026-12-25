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
const MAX_INTRO = 200;      // Zeichen pro Intro-Zeile
const MAX_AUTHOR = 80;      // Zeichen pro Verfasser*in-Name
const MAX_LIST = 300;       // Einträge pro Liste
const COOLDOWN_MS = 4000;   // Mindestabstand pro Gerät/IP (Beiträge)
const COOLDOWN_ENTRY_MS = 3000;  // Mindestabstand pro Gerät/IP (Einträge und Kommentare)
const MAX_USER_COMMENT = 100;    // Zeichen pro Gästekommentar
const MAX_USER_COMMENTS = 10;    // Gästekommentare pro Beitrag
const BOOT = crypto.randomBytes(4).toString('hex'); // ändert sich bei jedem Serverstart

const DEFAULT_INTROS = [
  'Der Herold verkündet:', 'Man munkelt im Dorf:', 'Gerüchte aus der Taverne:', 'Wahr oder frei erfunden?',
  'Die alte Kecke verrät:', 'Ein wandernder Barde singt:', 'Die Gänsehirtin hat es gehört:', 'Sieben von zehn Kutschern schwören:',
  'Der Dorfpfarrer streut:', 'Flüsterei am Brunnen:', 'Ein Bauernkreuzzug ist ausgebrochen:', 'Zwergenwerk verkündet:',
  'Alchemisten der Nachbarstadt behaupten:', 'Der Zunftmeister lügt nicht (oder doch?):', 'Aus den Archiven des Klosters:',
  'Von Pilgern überbracht:', 'Die Waldfrau flüstert:', 'Im Kräutergarten erzählt man sich:', 'Der Hofnarr tuschelt:',
  'Laut des Mühlburschen:', 'Brief eines fahrenden Ritters:', 'Gerücht der Garküche:', 'Vom Marktgeschrei:',
  'Die Apothekerin schwört:', 'Ein Kartenleserin prophezeit:', 'Der Müller ist sich sicher:', 'Spione aus dem Burgturm melden:',
  'Am Lagerfeuer erzählt:', 'Die Elfen haben es gesehen:', 'Ein Zwerg hats gezählt:', 'Der Böttcher murmelt:',
  'Was dir niemand sagt:', 'Vom Ritterorden streng geheim:', 'Der Kämmerer rechnet:', 'In der Badestube kursiert:',
  'Die Nonne kreidet an:', 'Der Söldner gesteht:', 'Steinmetze flüstern:', 'Ein Pilger dokumentiert:',
  'Die Hebamme von Dunhollow warnt:', 'Vom Narrenfest berichtet:', 'Händler erzählen sich:', 'Der Falkner sah es mit eigenen Augen:',
  'Im Königssaal geflüstert:', 'Zahnarzt der Königin berichtet:', 'Der Gaukler spinnt:', 'Bauern schimpfen:',
  'Am Dorfbrunnen gehört:', 'Die Weide überwacht:', 'Der Feuerdiamant glüht geheimnisvoll:'
];
const DEFAULT_AUTHORS = [
  'Graf Dracula', 'Ritter Kunibert', 'Gandalf', 'Nostradamus', 'Das Orakel von Delphi', 'Zeus', 'Odin', 'Loki',
  'Frau Holle', 'Rumpelstilzchen', 'Till Eulenspiegel', 'Baron Münchhausen', 'Diogenes', 'Kleopatra', 'Napoleon',
  'Sokrates', 'Goethe', 'Rasputin', 'Meister Yoda', 'Der alte Falkner', 'Die Marktfrau Grete', 'Graf Otmar',
  'Der Burgvogt', 'Abt Matthis', 'Nonne Adelheid', 'Alchemist Balduin', 'Söldnerhauptmann Rothgar',
  'Bardin Grimhild', 'Die Waldfrau Hulda', 'Zunftmeister Oswald', 'Der Kräutermann Wendel', 'Hofsängerin Elke',
  'Der Müller Klause', 'Schmied Bertram', 'Die Hexe Ursel', 'Der Narrenkönig', 'Turnierritter Adelbert',
  'Gaukler Fidelius', 'Klosterbruder Pankratz', 'Die Mystikerin Isolde', 'Pestdoktor Schnabel', 'Bergmann Grimbart',
  'Die Kartenleserin Salome', 'Fahrender Händler Balduin', 'Die Weinkellnerin Rotrud', 'Der Glockenturm-Wächter',
  'Angsterregender Barde Wenzel', 'Bäuerin Notburga', 'Der Stallbursche Hinrich', 'Fürstin Adelgunde'
];
const DEFAULT_USERNAMES = [
  'FalknerFritz', 'TurmwacheTilda', 'MühlburscheMoritz', 'BaderstubeBerta', 'Zunftzottel', 'RösserichRolf',
  'KräuterKunigunde', 'FellhosenFred', 'Kerzenkieker', 'Brunnenbruder', 'ZiegenzirkusZachäus', 'HolzhackerHinnerk',
  'SaufbüttelSusanne', 'DachdeckerDiedrich', 'LehmgrubeLene', 'SchwarzkünstlerSimon', 'MistkarrenMarie',
  'SchmiedeSven', 'PergamentPaul', 'TavernenTroll', 'WeinfassWerner', 'KettenhemdKarla', 'HeroldHansel',
  'FischfängerFrieda', 'TorwachtTorsten', 'SteinmetzSaskia', 'PflugscharPia', 'MarktschreierMaik',
  'LandstreicherLotte', 'HeubodenHeinz', 'GlockengießerGustav', 'SchnapsbrennerSelma', 'WindmühlenWilli',
  'AalfangerAdele', 'BergwerkBerti', 'HeilerHedwig', 'ReitknechtRudi', 'GänsehirtinGunda', 'JagdhornJakob',
  'WolfshexeWilma', 'KornkammerKlara', 'PechvogelPieter', 'LaternenLudwig', 'SpinnstubeSibylle',
  'BurgfräuleinBeate', 'WandergeselleWenzel', 'SensenmannSigi', 'HühnerhofHanna', 'VerliesVincenz', 'MetMetusalem'
];
const DEFAULT_COMMENTS = [
  'WAAAS?', 'Pest!', 'Hexenwerk!', 'So ein Unsinn, und doch schön', 'Ganz sicher von der Zunft bezahlt',
  'Meine Kuh hat das längst gewusst', 'So spricht der Teufel', 'Wahr oder gelogen, beides gut', 'Bloß nicht dem Pfarrer sagen!',
  'Der Graf wird das hören wollen', 'Ich schwöre bei meinem Bart!', 'So steht es in keiner Chronik',
  'Hat der Barde schon besungen', 'Zehn Gulden drauf, dass es stimmt', 'Wer hat das gehört? Nur der Narr!',
  'Die Kirche wird das nicht freuen', 'Soll das ein Scherz sein, Narr?', 'Steht sogar auf dem Marktbrunnen',
  'Bei meinem Helm, was für ein Unsinn', 'Vorsicht, Inquisition!', 'Meine Karten sagten es voraus',
  'Der Müller lügt, wie immer', 'Das Beste, was ich je in der Taverne hörte', 'Läuft das auch im Königreich über?',
  'Sobald der Herzog das erfährt...', 'Finde ich mutig, finde ich toll', 'Schon wieder die Nachbarschaftshexer',
  'Wer zahlt denn den Herold?', 'So ein Landstreicher meldet sich nie zu Wort', 'Brauchen wir den Dorfgeist?',
  'Läuft bei der Tünche', 'Aber wirklich, diesmal ist es WAHR', 'Ohne Quellangabe nur Halbwahr',
  'Der Söldner nickt andächtig', 'Auch die Gänse gucken irritiert', 'Das weiß jeder Drohnen falconer',
  'Wird Zeit, dass jemand es ausspricht!', 'Schießt das in den Burgturm!', 'Meine Omi kannte diesen Trick schon',
  'Ich hab es gewusst, seit jeher', 'Das ist Gold wert, wortwörtlich', 'Nicht dem Abt zeigen!',
  'Genau wie beim letzten Pestjahr', 'Der Barde singt es morgen in 12 Städten', 'Und niemand staunt mehr...',
  'Dafür brennt man halt leicht', 'Diese Chronik vergisst man nie', 'So war das bei uns am Hof auch',
  'Ich glaube der Sturmvogel nicht ganz', 'Warte, bis das Königshaus das hört!'
];
const DEFAULT_SETTINGS = { ticker: true, intros: true, authors: true, reactions: true, scoreboard: true };
// Teams: vier feste Plätze, Namen und Punkte werden in data.json mitgespeichert
const TEAMS = 4;
const MAX_SCORE_LOG = 30;
const DEFAULT_TEAM_NAMES = ['Ritterorden', 'Drachenhorde', 'Hexenzirkel', 'Gauklertruppe'];

// Alle bearbeitbaren Textlisten: Schlüssel -> max. Zeichen pro Eintrag, Standardwerte
const LISTS = {
  intros:      { max: MAX_INTRO,  def: DEFAULT_INTROS },
  authors:     { max: MAX_AUTHOR, def: DEFAULT_AUTHORS },
  usernames:   { max: 60,         def: DEFAULT_USERNAMES },
  commentPool: { max: 120,        def: DEFAULT_COMMENTS }
};
// Was Gäste auf /extras hinzufügen dürfen: Typ -> Liste, max. Zeichen
const GUEST_ENTRY = {
  author:   { key: 'authors',     max: 40 },
  username: { key: 'usernames',   max: 30 },
  intro:    { key: 'intros',      max: 100 },
  comment:  { key: 'commentPool', max: 100 }
};

function clean1(s, max) { return [...String(s == null ? '' : s).replace(/\s+/g, ' ').trim()].slice(0, max).join(''); }
function cleanList(arr, max) {
  if (!Array.isArray(arr)) return null;
  const out = [];
  for (const x of arr) { const s = clean1(x, max); if (s && !out.includes(s)) out.push(s); if (out.length >= MAX_LIST) break; }
  return out;
}
function cleanSettings(d, base) {
  d = d && typeof d === 'object' ? d : {};
  base = base || DEFAULT_SETTINGS;
  const b = k => (d[k] === undefined ? !!base[k] : !!d[k]);
  return { ticker: b('ticker'), intros: b('intros'), authors: b('authors'), reactions: b('reactions'), scoreboard: b('scoreboard') };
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
    posts.push({ id, text: v.text, t: Number(x.t) || Date.now(), comments });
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
  for (const k of Object.keys(LISTS)) out[k] = cleanList(d[k], LISTS[k].max) || LISTS[k].def.slice();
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
      settings: S.settings, intros: S.intros, authors: S.authors, usernames: S.usernames, commentPool: S.commentPool,
      teams: S.teams, scores: S.scores
    });
  }
  if (p === '/api/posts' && req.method === 'GET') {
    return send(res, 200, S.posts.map(({ id, text }) => ({ id, text })));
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
      S.posts.push({ id: newId(), text: v.text, t: now, comments: [] });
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

  // Textlisten (Header, Verfasser*innen, Usernamen, Kommentar-Pool): Array = speichern, null = Standard
  if (p === '/api/lists' && req.method === 'PUT') {
    if (!isAdmin(url)) return send(res, 403, { error: 'Kein Zugriff.' });
    return readJson(req, d => {
      for (const k of Object.keys(LISTS)) {
        if (d[k] === null) S[k] = LISTS[k].def.slice();
        else if (Array.isArray(d[k])) S[k] = cleanList(d[k], LISTS[k].max);
      }
      save();
      const out = { ok: true };
      for (const k of Object.keys(LISTS)) out[k] = S[k];
      send(res, 200, out);
    }, 524288);
  }

  // Gäste: neuen Eintrag in eine Liste (Verfasser*in, Username, Header, Zufalls-Kommentar)
  if (p === '/api/entries' && req.method === 'POST') {
    const ip = clientIp(req), now = Date.now();
    if (now - (lastEntry.get(ip) || 0) < COOLDOWN_ENTRY_MS) return send(res, 429, { error: 'Kurz warten, dann nochmal.' });
    return readJson(req, d => {
      if (!Object.prototype.hasOwnProperty.call(GUEST_ENTRY, d.type)) return send(res, 400, { error: 'Unbekannte Art von Eintrag.' });
      const spec = GUEST_ENTRY[d.type];
      const v = validateShort(d.text, spec.max);
      if (v.error) return send(res, 400, { error: v.error });
      const list = S[spec.key];
      if (list.some(x => x.toLowerCase() === v.text.toLowerCase())) return send(res, 409, { error: 'Das gibt es schon.' });
      if (list.length >= MAX_LIST) return send(res, 507, { error: 'Die Liste ist voll.' });
      lastEntry.set(ip, now);
      list.push(v.text);
      save();
      send(res, 201, { ok: true });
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
