import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, cpSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from '../server/server.mjs';

let n = 0;
/** A separate copy of the app's storage, as if it were another phone. */
const phone = async () => { const m = await import(`../src/store.js?p=${n++}`); await m.load(); m.setPrefs({}); return m; };
const boot = async (dir = mkdtempSync(join(tmpdir(), 'amp-')), port = 0) => ({ dir, ...(await start({ dataDir: dir, port, quiet: true })) });
const url = (s) => `http://127.0.0.1:${s.port}`;
const quiet = (p) => { p.syncSoon = () => {}; };
const team = async () => {
  const s = await boot();
  const a = await phone(), b = await phone();
  await a.connect({ url: url(s), code: s.setup, name: 'Ana' });
  const { code } = await a.call('/api/invite', {});
  await b.connect({ url: url(s), code, name: 'Ben' });
  return { s, a, b, end: async () => { [a, b].forEach((p) => { p.S.server = null; }); await s.close(); rmSync(s.dir, { recursive: true, force: true }); } };
};

test('changes travel both ways and edits to different fields merge', async () => {
  const { s, a, b, end } = await team();
  const id = a.create('animal', { name: 'Coco', intake: '2026-12-23', status: 'quarantine' });
  await a.sync(); await b.sync();
  assert.equal(b.one(id).name, 'Coco'); assert.equal(b.one(id).code, '26-001');
  a.update(id, { color: 'Brown' }); b.update(id, { 'in.eyes': { v: 'ok' } });
  await a.sync(); await b.sync(); await a.sync();
  assert.equal(a.one(id).color, 'Brown'); assert.deepEqual(a.one(id)['in.eyes'], { v: 'ok' }); assert.equal(b.one(id).color, 'Brown');
  b.update(id, { color: null }); await b.sync(); await a.sync();
  assert.equal('color' in a.one(id), false);
  await end();
});

test('the same dose logged on two offline phones is kept and flagged', async () => {
  const { a, b, end } = await team();
  const dose = { plan: 'p', slot: 'p@2026-12-23T09:00', outcome: 'given' };
  const id = `dose:${dose.slot}`;
  a.create('dose', { ...dose, by: a.S.me.id, at: '2026-12-23T13:00:00Z' }, id);
  b.create('dose', { ...dose, by: b.S.me.id, at: '2026-12-23T13:05:00Z' }, id);
  await a.sync(); await b.sync(); await a.sync();
  for (const p of [a, b]) {
    const d = p.all('dose');
    assert.equal(d.length, 2); assert.equal(d.filter((x) => x.dup).length, 1);
    assert.equal(p.one(id).by, a.S.me.id);
  }
  assert.ok(b.S.notes.some((x) => x.kind === 'double'));
  await end();
});

test('undo then log again works, on either phone', async () => {
  const { a, b, end } = await team();
  const id = 'dose:q@2026-12-23T09:00';
  a.create('dose', { plan: 'q', slot: 'q@2026-12-23T09:00', by: a.S.me.id, at: 'x' }, id);
  a.remove(id); await a.sync(); await b.sync();
  assert.equal(b.one(id), undefined);
  b.create('dose', { plan: 'q', slot: 'q@2026-12-23T09:00', by: b.S.me.id, at: 'y' }, id);
  await b.sync(); await a.sync();
  assert.equal(a.one(id).by, b.S.me.id); assert.equal(a.all('dose').length, 1);
  await end();
});

test('first claim wins, and taking over is deliberate', async () => {
  const { a, b, end } = await team();
  a.claim('z@1'); b.claim('z@1'); await a.sync(); await b.sync();
  assert.equal(b.one('claim:z@1').by, a.S.me.id);
  b.claim('z@1', true); await b.sync(); await a.sync();
  assert.equal(a.one('claim:z@1').by, b.S.me.id);
  await end();
});

test('a phone used alone first keeps its work when it connects', async () => {
  const s = await boot();
  const a = await phone();
  a.setMe({ id: 'solo123', name: 'Ana' });
  const id = a.create('animal', { name: 'Coco', lead: 'solo123' });
  await a.connect({ url: url(s), code: s.setup.toLowerCase().replace('-', ' '), name: 'Ana' });
  assert.equal(a.S.outbox.length, 0); assert.equal(a.S.me.id, 'solo123');
  const { code } = await a.call('/api/invite', {});
  const b = await phone();
  b.setMe({ id: 'solo123', name: 'Eve' });
  const mine = b.create('animal', { name: 'Mia', lead: 'solo123' });
  await b.connect({ url: url(s), code, name: 'Eve' });
  assert.notEqual(b.S.me.id, 'solo123', 'an invite never hands over an existing identity');
  assert.equal(b.one(mine).lead, b.S.me.id); assert.equal(b.one(id).lead, 'solo123');
  a.S.server = b.S.server = null; await s.close();
});

test('replayed requests are not applied twice', async () => {
  const { a, end } = await team();
  const op = { op: 'same-op', id: 'dose:r@1', type: 'dose', create: true, patch: { slot: 'r@1', by: a.S.me.id } };
  const body = { since: 0, server: a.S.serverId, ops: [op] };
  await a.call('/api/sync', body); const r = await a.call('/api/sync', body);
  assert.equal(r.changes.filter((c) => c.type === 'dose').length, 1); assert.equal(r.notes.length, 0);
  await end();
});

test('one unreadable change does not block the rest', async () => {
  const { a, end } = await team();
  const r = await a.call('/api/sync', { since: 0, ops: [{ op: 'b1', id: 'x y<', type: 'animal' }, null, { op: 'b2', id: 'good1', type: 'house', create: true, patch: { name: 'H' } }] });
  assert.equal(r.notes.length, 2); assert.ok(r.changes.some((c) => c.id === 'good1'));
  await end();
});

test('restoring yesterday\'s backup loses nothing the phones still have', async () => {
  const { s, a, b, end } = await team();
  const one = a.create('animal', { name: 'Old', intake: '2026-01-01' }); await a.sync();
  const saved = mkdtempSync(join(tmpdir(), 'bak-'));
  const srv2 = await (async () => { await s.close(); cpSync(s.dir, saved, { recursive: true }); return start({ dataDir: s.dir, port: 0, quiet: true }); })();
  a.S.server.url = b.S.server.url = url(srv2);
  const two = a.create('animal', { name: 'New', intake: '2026-02-01' }); await a.sync(); await b.sync();
  assert.equal(b.one(two).code, '26-002');
  await srv2.close();
  const srv3 = await start({ dataDir: saved, port: 0, quiet: true });
  a.S.server.url = b.S.server.url = url(srv3);
  await b.sync(); await b.sync(); await a.sync(); await a.sync();
  for (const p of [a, b]) { assert.equal(p.one(one).name, 'Old'); assert.equal(p.one(two).name, 'New'); assert.equal(p.one(two).code, '26-002'); }
  const three = b.create('animal', { name: 'Next', intake: '2026-03-01' }); await b.sync();
  assert.equal(b.one(three).code, '26-003');
  a.S.server = b.S.server = null; await srv3.close();
});

test('strangers get nothing', async () => {
  const { s, a, b, end } = await team();
  const u = url(s);
  for (const [m, p] of [['POST', '/api/sync'], ['POST', '/api/invite'], ['GET', '/api/files/abcdefgh1'], ['POST', '/api/member']])
    assert.equal((await fetch(u + p, { method: m, body: m === 'POST' ? '{}' : undefined })).status, 401, p);
  await assert.rejects(b.call('/api/invite', {}), /organizer/);
  await assert.rejects(b.call('/api/member', { id: a.S.me.id, removed: true }), /organizer/);
  await assert.rejects(a.call('/api/member', { id: a.S.me.id, admin: false }), /at least one/);
  await assert.rejects(a.call('/api/join', { code: s.setup, name: 'x' }), /invite code/);
  for (const p of ['/..%2f..%2fdata/amparo.db', '/%2e%2e/server.mjs', '/api/files/..%2fx']) assert.notEqual((await fetch(u + p)).status, 200);
  for (let i = 0; i < 12; i++) await a.call('/api/join', { code: 'nope', name: 'x' }).catch(() => {});
  await assert.rejects(a.call('/api/join', { code: 'nope', name: 'x' }), /Wait a minute/);
  await a.call('/api/member', { id: b.S.me.id, removed: true });
  await b.sync(); assert.match(b.S.error, /not signed in/);
  await end();
});

test('photos arrive on the other phone, and only photos and PDFs are taken', async () => {
  const { s, a, b, end } = await team();
  const id = await a.saveFile(new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' }));
  await a.sync();
  assert.equal(a.S.files.length, 0); assert.match(await b.fileUrl(id), /^blob:/);
  await assert.rejects(a.call('/api/files/zzzzzzzz1', new Blob(['<script>']), { method: 'PUT', type: 'text/html' }), /Only photos/);
  await end();
});

test('offline work waits, and a backup file is made', async () => {
  const { s, a, b, end } = await team();
  const good = a.S.server.url; a.S.server.url = 'http://127.0.0.1:1';
  const id = a.create('house', { name: 'Blue' }); await a.sync();
  assert.equal(a.S.error, 'offline'); assert.equal(a.S.outbox.length, 1); assert.equal(a.one(id).name, 'Blue');
  a.S.server.url = good; await a.sync(); await b.sync();
  assert.equal(b.one(id).name, 'Blue');
  assert.ok(readdirSync(join(s.dir, 'backups')).some((f) => f.endsWith('.db'))); assert.ok(!existsSync(join(s.dir, 'setup-code.txt')));
  await end();
});
