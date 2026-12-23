import test from 'node:test';
import assert from 'node:assert/strict';
import { slotsBetween, planState, agenda, doseWarning, daysLate, slotId, gapHours, toDate } from '../src/engine.js';

const at = (d, t) => toDate(d, t);
const log = (p, d, t, extra = {}) => ({ plan: p.id, slot: slotId(p.id, d, t), at: at(d, t).toISOString(), by: 'x', outcome: 'given', ...extra });

test('three-dose deworming, 14 days apart, stops after the third', () => {
  const p = { id: 'w', mode: 'interval', every: '14', anchor: '2026-12-23', times: ['09:00'], total: '3' };
  const s = slotsBetween(p, at('2026-12-01'), at('2027-06-01'));
  assert.deepEqual(s.map((x) => x.day), ['2026-12-23', '2027-01-06', '2027-01-20']);
  const st = planState(p, [log(p, '2026-12-23', '09:00')], at('2026-12-24', '10:00'));
  assert.equal(st.given, 1); assert.equal(st.next.day, '2027-01-06'); assert.equal(st.complete, false);
  const all = ['2026-12-23', '2027-01-06', '2027-01-20'].map((d) => log(p, d, '09:00'));
  assert.equal(planState(p, all, at('2027-01-21')).complete, true);
});
test('moving the next date keeps earlier doses in the count', () => {
  const p = { id: 'w', mode: 'interval', every: 14, anchor: '2027-01-09', times: ['09:00'], total: 3 };
  const st = planState(p, [log(p, '2026-12-23', '09:00')], at('2027-01-08'));
  assert.equal(st.given, 1);
  const left = slotsBetween(p, at('2026-12-01'), at('2027-12-01'), 1);
  assert.deepEqual(left.map((x) => x.day), ['2027-01-09', '2027-01-23']);
});
test('moving the date halfway through a twice-a-day day counts right', () => {
  const p = { id: 'a', mode: 'daily', anchor: '2026-12-23', times: ['08:00', '20:00'], total: 4 };
  const logs = [log(p, '2026-12-22', '20:00'), log(p, '2026-12-23', '08:00')];
  const st = planState(p, logs, at('2026-12-23', '12:00'));
  assert.equal(st.given, 2);
  assert.deepEqual(st.open.slice(0, 3).map((s) => s.id), ['a@2026-12-23T20:00', 'a@2026-12-24T08:00']);
});
test('long gaps still show the next one', () => {
  const p = { id: 'f', mode: 'interval', every: 90, anchor: '2026-10-01', times: ['09:00'] };
  assert.equal(planState(p, [log(p, '2026-10-01', '09:00')], at('2026-10-02')).next.day, '2026-12-30');
  const y = { id: 'o', mode: 'once', anchor: '2027-11-01', times: ['10:00'] };
  assert.equal(planState(y, [], at('2026-12-23')).next.day, '2027-11-01');
  const far = { ...p, anchor: '2027-08-01' };
  assert.equal(planState(far, [], at('2026-12-23')).next.day, '2027-08-01');
});
test('daylight saving days and month ends do not shift doses', () => {
  const p = { id: 'd', mode: 'daily', anchor: '2027-02-26', times: ['09:00'] };
  assert.deepEqual(slotsBetween(p, at('2027-02-26'), at('2027-03-02', '23:00')).map((s) => s.day), ['2027-02-26', '2027-02-27', '2027-02-28', '2027-03-01', '2027-03-02']);
});
test('missed doses fold into one late card', () => {
  const p = { id: 'm', name: 'Pill', mode: 'daily', anchor: '2026-12-20', times: ['08:00', '20:00'] };
  const a = agenda([p], new Map([['m', [log(p, '2026-12-20', '08:00')]]]), at('2026-12-22', '12:00'));
  assert.equal(a.late.length, 1); assert.equal(a.late[0].slot.id, 'm@2026-12-22T08:00'); assert.equal(a.late[0].missed, 3);
  assert.equal(a.today.length, 1); assert.equal(a.today[0].slot.time, '20:00');
});
test('due less than an hour ago is due, not late', () => {
  const p = { id: 'm', name: 'Pill', mode: 'daily', anchor: '2026-12-22', times: ['08:00'] };
  assert.equal(agenda([p], new Map(), at('2026-12-22', '08:40')).late.length, 0);
  assert.equal(agenda([p], new Map(), at('2026-12-22', '09:10')).late.length, 1);
});
test('warns when a second dose comes too soon', () => {
  const p = { id: 'm', mode: 'daily', anchor: '2026-12-22', times: ['08:00', '20:00'] };
  assert.equal(gapHours(p), 12);
  const logs = [{ ...log(p, '2026-12-22', '08:00'), at: at('2026-12-22', '19:00').toISOString() }];
  assert.ok(doseWarning(p, logs, null, at('2026-12-22', '20:00')));
  assert.equal(doseWarning(p, logs, null, at('2026-12-23', '02:00')), null);
});
test('late interval doses are noticed, daily ones are not', () => {
  assert.equal(daysLate({ mode: 'interval', every: 14 }, { day: '2026-12-23' }, at('2026-12-26')), 3);
  assert.equal(daysLate({ mode: 'daily' }, { day: '2026-12-23' }, at('2026-12-26')), 0);
});
test('skipped doses are not counted as given', () => {
  const p = { id: 's', mode: 'daily', anchor: '2026-12-22', times: ['08:00'], total: 2 };
  const st = planState(p, [log(p, '2026-12-22', '08:00', { outcome: 'skipped' }), log(p, '2026-12-23', '08:00')], at('2026-12-24'));
  assert.equal(st.given, 1); assert.equal(st.skipped, 1); assert.equal(st.complete, true);
});
