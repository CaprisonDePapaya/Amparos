// Everything the app knows, kept on the phone first. Changes are applied here
// right away, queued, and sent to the server whenever it can be reached.
import { useEffect, useState } from 'preact/hooks';

export const uid = () => [...crypto.getRandomValues(new Uint8Array(9))].map((b) => b.toString(36).padStart(2, '0')).join('').slice(0, 14);

// ---------- phone storage (falls back to memory if the browser refuses) ----------
let idb = null;
const mem = { kv: new Map(), blobs: new Map() };
export async function openStorage(name = 'amparo') {
  try {
    idb = await new Promise((ok, no) => {
      const r = indexedDB.open(name, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('blobs'); };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
      setTimeout(() => no(new Error('timeout')), 4000);
    });
  } catch { idb = null; }
}
const io = (store, mode, fn) => new Promise((ok, no) => {
  const t = idb.transaction(store, mode);
  const r = fn(t.objectStore(store));
  t.oncomplete = () => ok(r?.result);
  t.onerror = t.onabort = () => no(t.error);
});
const get = (s, k) => (idb ? io(s, 'readonly', (o) => o.get(k)) : Promise.resolve(mem[s].get(k)));
const put = (s, k, v) => (idb ? io(s, 'readwrite', (o) => o.put(v, k)) : Promise.resolve(void mem[s].set(k, v)));
export const canKeep = () => !!idb;

// ---------- state ----------
const blank = () => ({ base: {}, outbox: [], files: [], me: null, members: [], server: null, rev: 0, serverId: null, lastSync: null, prefs: { remind: true, overdue: true, houses: [], quiet: false } });
export const S = { ...blank(), view: new Map(), ready: false, syncing: false, error: null, notes: [] };
const subs = new Set();
const emit = () => subs.forEach((f) => f());
export const onChange = (f) => { subs.add(f); return () => { subs.delete(f); }; };
export function useStore() {
  const [, set] = useState(0);
  // Draw once more on subscribing: a fast sync can finish before this runs.
  useEffect(() => { const again = () => set((n) => n + 1); again(); return onChange(again); }, []);
  return S;
}

let saving = Promise.resolve();
const persist = () => {
  const { base, outbox, files, me, members, server, rev, serverId, lastSync, prefs } = S;
  const snap = structuredClone({ base, outbox, files, me, members, server, rev, serverId, lastSync, prefs });
  saving = saving.then(() => put('kv', 'state', snap)).catch((e) => { S.error = `This phone could not save: ${e?.message || 'storage is full'}`; emit(); });
  return saving;
};

const applyOp = (d, op) => {
  if (op.del) return null;
  if (!d && !op.create) return null;
  const n = { ...d, ...op.patch };
  for (const k in n) if (n[k] === null) delete n[k];
  return n;
};
function rebuild(id) {
  const b = S.base[id];
  let d = b && !b.deleted ? b.d : null;
  let type = b?.type;
  for (const op of S.outbox) if (op.id === id) { type = op.type; d = applyOp(d, op); }
  if (d) S.view.set(id, { id, type, ...d }); else S.view.delete(id);
}
const rebuildAll = () => {
  S.view = new Map();
  new Set([...Object.keys(S.base), ...S.outbox.map((o) => o.id)]).forEach(rebuild);
};

export async function load() {
  Object.assign(S, blank(), (await get('kv', 'state').catch(() => null)) || {});
  rebuildAll();
  S.ready = true;
  emit();
}

const queue = (op) => {
  S.outbox.push({ op: uid(), at: new Date().toISOString(), ...op });
  rebuild(op.id);
};
const flush = () => { persist(); emit(); syncSoon(); };

export const all = (type) => [...S.view.values()].filter((r) => r.type === type);
export const one = (id) => S.view.get(id);
export function create(type, d, id = uid()) { queue({ id, type, create: true, patch: d }); flush(); return id; }
export function update(id, patch) {
  const r = one(id);
  if (!r) return;
  const p = {};
  for (const k in patch) if (JSON.stringify(patch[k] ?? null) !== JSON.stringify(r[k] ?? null)) p[k] = patch[k] ?? null;
  if (!Object.keys(p).length) return;
  queue({ id, type: r.type, patch: p });
  flush();
}
export function remove(id) { const r = one(id); if (r) { queue({ id, type: r.type, del: true }); flush(); } }
export function claim(slot, force = false) { queue({ id: `claim:${slot}`, type: 'claim', create: true, force, patch: { slot, by: S.me.id, at: new Date().toISOString() } }); flush(); }

export const setPrefs = (p) => { S.prefs = { ...S.prefs, ...p }; persist(); emit(); };
export const setMe = (me) => { S.me = me; S.members = [{ ...me, admin: true, removed: false }]; persist(); emit(); };
export const nameOf = (id) => (id === S.me?.id ? 'You' : S.members.find((m) => m.id === id)?.name || 'Someone');
export const dismissNote = (i) => { S.notes.splice(i, 1); emit(); };

// ---------- photos and documents ----------
const urls = new Map();
export async function saveFile(blob) {
  const id = `${uid()}${uid()}`;
  await put('blobs', id, blob);
  S.files.push(id);
  persist();
  syncSoon();
  return id;
}
export async function fileUrl(id) {
  if (urls.has(id)) return urls.get(id);
  let b = await get('blobs', id).catch(() => null);
  if (!b && S.server) {
    const r = await fetch(`${S.server.url}/api/files/${id}`, { headers: { Authorization: `Bearer ${S.server.token}` } });
    if (!r.ok) throw new Error('Not here yet');
    b = await r.blob();
    put('blobs', id, b).catch(() => {});
  }
  if (!b) throw new Error('Not here yet');
  const u = URL.createObjectURL(b);
  urls.set(id, u);
  return u;
}

// ---------- server ----------
export class Offline extends Error {}
export async function call(path, body, { url = S.server?.url, token = S.server?.token, method = 'POST', type = 'application/json' } = {}) {
  let r;
  try {
    r = await fetch(url + path, {
      method,
      headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(body !== undefined && { 'Content-Type': type }) },
      body: body === undefined ? undefined : type === 'application/json' ? JSON.stringify(body) : body,
      signal: AbortSignal.timeout(type === 'application/json' ? 20000 : 90000),
    });
  } catch { throw new Offline('The server cannot be reached right now.'); }
  const j = await r.json().catch(() => null);
  if (!r.ok || !j) throw Object.assign(new Error(j?.error || `The server answered ${r.status}.`), { status: r.status });
  return j;
}

export const cleanUrl = (s) => {
  let u = String(s || '').trim().replace(/\/+$/, '');
  if (u && !/^https?:\/\//i.test(u)) u = `http://${u}`;
  return u;
};

export async function connect({ url, code, name }) {
  const u = cleanUrl(url);
  let hello;
  try { hello = await call('/api/hello', undefined, { url: u, token: null, method: 'GET' }); } catch (e) {
    throw e instanceof Offline ? new Error('No answer from that address. Check it, and check this phone is on the same Wi-Fi or on Tailscale.') : new Error('Something answered, but it is not an Amparo server.');
  }
  if (hello.app !== 'amparo') throw new Error('Something answered, but it is not an Amparo server.');
  const r = await call('/api/join', { name, code, memberId: S.me?.id }, { url: u, token: null });
  const was = S.me?.id;
  S.me = { id: r.memberId, name };
  // Whatever this phone logged on its own now belongs to its server identity.
  if (was && was !== r.memberId) for (const o of S.outbox) for (const k in o.patch || {}) if (o.patch[k] === was) o.patch[k] = r.memberId;
  Object.assign(S, { server: { url: u, token: r.token }, rev: 0, serverId: null, error: null });
  rebuildAll();
  await persist();
  await sync();
  emit();
}
export async function disconnect() {
  S.server = null;
  await persist();
  emit();
}

let timer;
export const syncSoon = (ms = 400) => { clearTimeout(timer); timer = setTimeout(sync, ms); };
let running = null;
export function sync() {
  if (!S.server) return Promise.resolve(false);
  running ||= doSync().finally(() => { running = null; });
  return running;
}
async function doSync() {
  S.syncing = true;
  emit();
  let again = false;
  try {
    const sent = S.outbox.slice(0, 500);
    const had = S.serverId;
    const r = await call('/api/sync', { since: S.rev, server: S.serverId, ops: sent });
    const lost = [];
    if (r.fresh) {
      // First sync, or the server was restored from a backup. Put back
      // anything this phone has that the server no longer knows about.
      if (had) {
        const known = new Set(r.changes.map((c) => c.id));
        for (const [id, b] of Object.entries(S.base)) if (!b.deleted && !known.has(id)) lost.push({ op: uid(), at: new Date().toISOString(), id, type: b.type, create: true, restore: true, patch: b.d });
      }
      S.base = {};
    }
    for (const c of r.changes) S.base[c.id] = { type: c.type, d: c.d, deleted: c.deleted };
    const gone = new Set(sent.map((o) => o.op));
    S.outbox = [...lost, ...S.outbox.filter((o) => !gone.has(o.op))];
    Object.assign(S, { rev: r.rev, serverId: r.server, members: r.members, lastSync: Date.now(), error: null });
    const m = r.members.find((x) => x.id === r.me);
    if (m) S.me = { id: m.id, name: m.name, admin: m.admin };
    S.notes.push(...r.notes.filter((n) => n.kind !== 'gone'));
    rebuildAll();
    again = S.outbox.length > 0;
    while (S.files.length) {
      const id = S.files[0];
      const b = await get('blobs', id);
      if (b) await call(`/api/files/${id}`, b, { method: 'PUT', type: b.type || 'image/jpeg' });
      S.files.shift();
    }
  } catch (e) {
    S.error = e instanceof Offline ? 'offline' : e.message;
    again = false;
  }
  S.syncing = false;
  persist();
  emit();
  if (again) syncSoon(50);
  return !S.error;
}
export const forget = async () => { Object.assign(S, blank()); rebuildAll(); await persist(); emit(); };
