// Amparo sync server. One file, no packages to install: it needs only Node 22
// or newer. Data lives in DATA_DIR as a SQLite file plus a folder of photos.
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { mkdirSync, existsSync, writeFileSync, readFileSync, readdirSync, unlinkSync, renameSync, rmSync } from 'node:fs';
import { join, extname, normalize, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const MAX_JSON = 5e6;
const MAX_FILE = 20e6;
const FILE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const TYPES = ['animal', 'plan', 'dose', 'claim', 'health', 'record', 'house'];
const APP_ORIGINS = ['http://localhost', 'https://localhost', 'capacitor://localhost'];
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

const sha = (s) => createHash('sha256').update(s).digest('hex');
const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const code = () => {
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const s = [...randomBytes(10)].map((b) => abc[b % abc.length]).join('');
  return `${s.slice(0, 5)}-${s.slice(5)}`;
};
const cleanCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
class Fail extends Error {
  constructor(status, msg) { super(msg); this.status = status; }
}

export function start({ dataDir = process.env.DATA_DIR || join(here, 'data'), port = Number(process.env.PORT || 8787), www = process.env.WWW_DIR || join(here, 'www'), quiet = false } = {}) {
  mkdirSync(join(dataDir, 'files'), { recursive: true });
  mkdirSync(join(dataDir, 'backups'), { recursive: true });
  const db = new DatabaseSync(join(dataDir, 'amparo.db'));
  db.exec(`
    PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY, type TEXT NOT NULL, rev INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS records_rev ON records(rev);
    CREATE TABLE IF NOT EXISTS ops(op TEXT PRIMARY KEY, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS history(n INTEGER PRIMARY KEY, at TEXT NOT NULL, member TEXT NOT NULL, id TEXT NOT NULL, op TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS members(id TEXT PRIMARY KEY, name TEXT NOT NULL, admin INTEGER NOT NULL DEFAULT 0, removed INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS devices(token TEXT PRIMARY KEY, member TEXT NOT NULL, seen TEXT);
    CREATE TABLE IF NOT EXISTS invites(code TEXT PRIMARY KEY, member TEXT, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT NOT NULL);
  `);
  const q = {};
  const sql = (s) => (q[s] ||= db.prepare(s));
  const meta = (k) => sql('SELECT v FROM meta WHERE k=?').get(k)?.v;
  const setMeta = (k, v) => sql('INSERT INTO meta VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, String(v));
  const tx = (fn) => {
    db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
  };
  // Lets a phone notice that the server was wiped or restored from a backup.
  if (!meta('server')) setMeta('server', randomBytes(8).toString('hex'));
  const hasMembers = () => !!sql('SELECT 1 FROM members LIMIT 1').get();
  const setupFile = join(dataDir, 'setup-code.txt');
  if (!hasMembers()) {
    if (!meta('setup')) setMeta('setup', process.env.SETUP_CODE || code());
    writeFileSync(setupFile, meta('setup') + '\n', { mode: 0o600 });
    if (!quiet) console.log(`\n  First-time setup code: ${meta('setup')}\n  (also saved in data/setup-code.txt)\n`);
  }

  const members = () => sql('SELECT id,name,admin,removed FROM members ORDER BY rowid').all().map((m) => ({ ...m, admin: !!m.admin, removed: !!m.removed }));
  const auth = (req) => {
    const t = /^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1];
    const row = t && sql('SELECT m.id,m.name,m.admin,d.token FROM devices d JOIN members m ON m.id=d.member WHERE d.token=? AND m.removed=0').get(sha(t));
    if (!row) throw new Fail(401, 'This phone is not signed in any more. Ask for a new invite.');
    return row;
  };
  const admin = (req) => {
    const m = auth(req);
    if (!m.admin) throw new Fail(403, 'Only an organizer can do that.');
    return m;
  };
  const newDevice = (member) => {
    const t = randomBytes(32).toString('hex');
    sql('INSERT INTO devices VALUES(?,?,?)').run(sha(t), member, new Date().toISOString());
    return t;
  };

  // Codes are long and random; this only stops someone hammering the door.
  let tries = [];
  const throttle = () => {
    const now = Date.now();
    tries = tries.filter((t) => now - t < 60_000);
    if (tries.length >= 10) throw new Fail(429, 'Too many wrong codes. Wait a minute and try again.');
  };
  const wrong = (msg) => { tries.push(Date.now()); throw new Fail(403, msg); };

  const idOk = (s) => typeof s === 'string' && s.length <= 200 && /^[\w:@.~+-]+$/.test(s);
  const nameOk = (s) => {
    const n = String(s || '').trim().slice(0, 40);
    if (!n) throw new Fail(400, 'Enter a name.');
    return n;
  };

  function join_({ name, code: given, memberId }) {
    throttle();
    const c = cleanCode(given);
    return tx(() => {
      let id = idOk(memberId) ? memberId : randomBytes(8).toString('hex');
      if (!hasMembers()) {
        if (!same(sha(c), sha(cleanCode(meta('setup'))))) wrong('That setup code is not right.');
        sql('INSERT INTO members(id,name,admin) VALUES(?,?,1)').run(id, nameOk(name));
        rmSync(setupFile, { force: true });
      } else {
        const inv = sql('SELECT * FROM invites WHERE code=?').get(sha(c));
        if (!inv || inv.expires < Date.now()) wrong('That invite code is wrong, used or expired.');
        if (inv.member) {
          id = inv.member;
        } else {
          // Someone else's id is never handed over: only a "new phone" invite does that.
          if (sql('SELECT 1 FROM members WHERE id=?').get(id)) id = randomBytes(8).toString('hex');
          sql('INSERT INTO members(id,name) VALUES(?,?)').run(id, nameOk(name));
        }
        sql('DELETE FROM invites WHERE code=?').run(inv.code);
      }
      return { token: newDevice(id), memberId: id };
    });
  }

  /** Applies one change. Returns a note for the phone when it did not apply as sent. */
  function apply(op, me, bump) {
    if (!op || !idOk(op.op) || !idOk(op.id) || !TYPES.includes(op.type)) throw new Fail(400, 'Unreadable change.');
    if (op.patch != null && (typeof op.patch !== 'object' || Array.isArray(op.patch))) throw new Fail(400, 'Unreadable change.');
    if (sql('SELECT 1 FROM ops WHERE op=?').get(op.op)) return null;
    sql('INSERT INTO ops VALUES(?,?)').run(op.op, Date.now());
    sql('INSERT INTO history(at,member,id,op) VALUES(?,?,?,?)').run(new Date().toISOString(), me.id, op.id, JSON.stringify(op));
    const cur = sql('SELECT * FROM records WHERE id=?').get(op.id);
    if (cur && cur.type !== op.type) throw new Fail(400, 'Unreadable change.');
    const old = cur && !cur.deleted ? JSON.parse(cur.data) : null;
    const put = (id, data, deleted = 0) =>
      sql('INSERT INTO records VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET rev=excluded.rev,deleted=excluded.deleted,data=excluded.data').run(id, op.type, bump(), deleted, JSON.stringify(data));

    if (op.del) { if (old) put(op.id, op.type === 'animal' ? old : {}, 1); return null; }
    const patch = { ...op.patch };
    // A phone putting back what a restored backup had lost sends records whole.
    if (op.restore) {
      if (cur) return null;
      const c = op.type === 'animal' && /^(\d\d)-(\d+)$/.exec(patch.code || '');
      if (c) setMeta(`animals:${c[1]}`, Math.max(Number(meta(`animals:${c[1]}`) || 0), Number(c[2])));
      put(op.id, patch);
      return null;
    }
    delete patch.code;

    if (op.type === 'dose' && op.create) {
      patch.logged = me.id;
      patch.by ||= me.id;
      if (old) {
        // Two phones logged the same dose. Keep both, and say so loudly:
        // the animal may really have been given it twice.
        put(`${op.id}~${op.op}`, { ...patch, dup: true });
        return { kind: 'double', slot: patch.slot, first: old };
      }
      put(op.id, patch);
      return null;
    }
    if (op.type === 'claim') {
      if (old && old.by !== me.id && !op.force) return { kind: 'claimed', slot: patch.slot, first: old };
      put(op.id, { ...patch, by: me.id });
      return null;
    }
    // A change to something another phone deleted does not bring it back.
    if (!old && !op.create) return { kind: 'gone', id: op.id };
    const next = { ...old, ...patch };
    for (const k in next) if (next[k] === null) delete next[k];
    if (op.type === 'animal' && !next.code) {
      const y = String(next.intake || new Date().toISOString()).slice(2, 4);
      const n = Number(meta(`animals:${y}`) || 0) + 1;
      setMeta(`animals:${y}`, n);
      next.code = `${/^\d\d$/.test(y) ? y : '00'}-${String(n).padStart(3, '0')}`;
    }
    put(op.id, next);
    return null;
  }

  function sync({ since = 0, ops = [], server }, me) {
    if (!Array.isArray(ops) || ops.length > 1000) throw new Fail(400, 'Too many changes at once.');
    return tx(() => {
      let rev = Number(meta('rev') || 0);
      const notes = [];
      for (const op of ops) {
        let n;
        // One bad change must not hold up everything queued behind it.
        try { n = apply(op, me, () => ++rev); } catch (e) {
          if (!(e instanceof Fail)) throw e;
          n = { kind: 'rejected', id: String(op?.id) };
        }
        if (n) notes.push(n);
      }
      setMeta('rev', rev);
      const fresh = server !== meta('server') || since > rev;
      const changes = sql('SELECT id,type,rev,deleted,data FROM records WHERE rev>? ORDER BY rev').all(fresh ? 0 : since)
        .map((r) => ({ id: r.id, type: r.type, rev: r.rev, deleted: !!r.deleted, d: JSON.parse(r.data) }));
      sql('UPDATE devices SET seen=? WHERE token=?').run(new Date().toISOString(), me.token);
      return { rev, server: meta('server'), fresh, changes, notes, members: members(), me: me.id };
    });
  }

  const read = (req, max) => new Promise((ok, no) => {
    const parts = [];
    let n = 0;
    req.on('data', (c) => { n += c.length; if (n > max) { no(new Fail(413, 'That file is too big.')); req.resume(); } else parts.push(c); });
    req.on('end', () => ok(Buffer.concat(parts)));
    req.on('error', no);
  });
  const json = async (req) => {
    try { return JSON.parse((await read(req, MAX_JSON)).toString() || '{}'); } catch (e) { throw e instanceof Fail ? e : new Fail(400, 'Unreadable request.'); }
  };

  async function api(req, path) {
    const key = `${req.method} ${path}`;
    if (key === 'GET /api/hello') return { app: 'amparo', ready: hasMembers() };
    if (key === 'POST /api/join') return join_(await json(req));
    if (key === 'POST /api/sync') { const me = auth(req); return sync(await json(req), me); }
    if (key === 'POST /api/invite') {
      admin(req);
      const { memberId } = await json(req);
      if (memberId && !sql('SELECT 1 FROM members WHERE id=? AND removed=0').get(String(memberId))) throw new Fail(404, 'No such person.');
      const c = code();
      sql('DELETE FROM invites WHERE expires<?').run(Date.now());
      sql('INSERT INTO invites VALUES(?,?,?)').run(sha(cleanCode(c)), memberId ? String(memberId) : null, Date.now() + 7 * 864e5);
      return { code: c };
    }
    if (key === 'POST /api/member') {
      const me = auth(req);
      const b = await json(req);
      if (b.id !== me.id && !me.admin) throw new Fail(403, 'Only an organizer can do that.');
      const m = sql('SELECT * FROM members WHERE id=?').get(String(b.id));
      if (!m) throw new Fail(404, 'No such person.');
      if (b.name !== undefined) sql('UPDATE members SET name=? WHERE id=?').run(nameOk(b.name), m.id);
      if (me.admin && b.admin !== undefined) sql('UPDATE members SET admin=? WHERE id=?').run(b.admin ? 1 : 0, m.id);
      if (me.admin && b.removed !== undefined) {
        sql('UPDATE members SET removed=? WHERE id=?').run(b.removed ? 1 : 0, m.id);
        if (b.removed) { sql('DELETE FROM devices WHERE member=?').run(m.id); sql('DELETE FROM invites WHERE member=?').run(m.id); }
      }
      if (!sql('SELECT 1 FROM members WHERE admin=1 AND removed=0').get()) {
        sql('UPDATE members SET admin=1, removed=0 WHERE id=?').run(m.id);
        throw new Fail(400, 'There has to be at least one organizer.');
      }
      return { members: members() };
    }
    const f = /^\/api\/files\/([\w-]{8,80})$/.exec(path);
    if (f) {
      auth(req);
      const file = join(dataDir, 'files', f[1]);
      if (req.method === 'PUT') {
        const type = String(req.headers['content-type'] || '').split(';')[0];
        if (!FILE_TYPES.includes(type)) throw new Fail(415, 'Only photos and PDFs can be saved.');
        const body = await read(req, MAX_FILE);
        if (!existsSync(file)) {
          writeFileSync(`${file}.type`, type);
          writeFileSync(`${file}.tmp`, body);
          renameSync(`${file}.tmp`, file);
        }
        return { ok: true };
      }
      if (req.method === 'GET') {
        if (!existsSync(file)) throw new Fail(404, 'That file is not on the server yet.');
        return { raw: readFileSync(file), type: readFileSync(`${file}.type`, 'utf8') };
      }
    }
    throw new Fail(404, 'Not found.');
  }

  function statics(path) {
    const rel = normalize(decodeURIComponent(path === '/' ? '/index.html' : path));
    const file = join(www, rel);
    if (!file.startsWith(normalize(www) + sep) || !existsSync(file) || !extname(file)) throw new Fail(404, 'Not found.');
    return { raw: readFileSync(file), type: MIME[extname(file)] || 'application/octet-stream' };
  }

  const srv = createServer(async (req, res) => {
    const origin = req.headers.origin;
    if (APP_ORIGINS.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'authorization,content-type');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT');
      res.setHeader('Access-Control-Allow-Private-Network', 'true');
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (req.method === 'OPTIONS') return res.writeHead(204).end();
    try {
      const path = new URL(req.url, 'http://x').pathname;
      const out = path.startsWith('/api/') ? await api(req, path) : statics(path);
      if (out.raw) {
        res.writeHead(200, { 'Content-Type': out.type, 'Cache-Control': path.startsWith('/assets/') ? 'max-age=31536000, immutable' : 'no-cache', 'Content-Security-Policy': "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; connect-src *; frame-ancestors 'none'" });
        return res.end(out.raw);
      }
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(out));
    } catch (e) {
      if (!(e instanceof Fail)) console.error(e);
      res.writeHead(e.status || 500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: e.status ? e.message : 'The server had a problem. Nothing was lost.' }));
    }
  });

  // One backup a day, last 14 kept. Photos never change once saved, so
  // copying data/files is enough for those.
  function backup() {
    const dir = join(dataDir, 'backups');
    const name = `amparo-${new Date().toISOString().slice(0, 10)}.db`;
    if (existsSync(join(dir, name))) return;
    db.exec(`VACUUM INTO '${join(dir, name).replaceAll("'", "''")}'`);
    readdirSync(dir).filter((f) => /^amparo-.*\.db$/.test(f)).sort().slice(0, -14).forEach((f) => unlinkSync(join(dir, f)));
    sql('DELETE FROM ops WHERE at<?').run(Date.now() - 180 * 864e5);
  }
  const safeBackup = () => { try { backup(); } catch (e) { console.error('Backup failed:', e.message); } };
  safeBackup();
  const timer = setInterval(safeBackup, 36e5);
  timer.unref();

  return new Promise((ok) => srv.listen(port, () => {
    if (!quiet) console.log(`Amparo server is running on port ${srv.address().port}`);
    ok({ port: srv.address().port, setup: meta('setup'), close: () => { clearInterval(timer); srv.closeAllConnections(); return new Promise((r) => srv.close(() => { db.close(); r(); })); } });
  }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const s = await start();
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => s.close().then(() => process.exit(0)));
}
