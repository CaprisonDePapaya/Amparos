// Rescue vocabulary and the lookups that join plans, doses and animals.
import { all, one, S } from './store.js';
import { agenda, planState, slotsBetween, toDate, dayStr, addDays, daysBetween } from './engine.js';

export const STATUS = {
  quarantine: { t: 'Kept apart', c: 'blue' },
  treatment: { t: 'In treatment', c: 'orange' },
  healthy: { t: 'Healthy', c: 'green' },
  ready: { t: 'Ready for a home', c: 'yellow' },
  adopted: { t: 'Adopted', c: 'grey', gone: true },
  transferred: { t: 'Moved to another rescue', c: 'grey', gone: true },
  staying: { t: 'Family pet', c: 'ink' },
  died: { t: 'Passed away', c: 'grey', gone: true },
};
export const CARE = {
  med: 'Medicine', deworm: 'Deworming', flea: 'Fleas and ticks', eyes: 'Eye care', ears: 'Ear care', skin: 'Skin care',
  vaccine: 'Vaccine', vet: 'Vet visit', wound: 'Wound care', food: 'Special feeding', chore: 'Chore', other: 'Other',
};
export const isDose = (cat) => !['vet', 'chore', 'food', 'other', 'wound'].includes(cat);
export const AREAS = { eyes: 'Eyes', ears: 'Ears', skin: 'Skin and coat', teeth: 'Teeth and mouth', stool: 'Stool', eating: 'Eating and drinking', energy: 'Energy and mood', behavior: 'Behavior', injury: 'Injury', other: 'Something else' };
export const SEEN = { good: 'Looks good', watch: 'Keep watching', bad: 'Problem', better: 'Getting better' };
export const RECORD = { visit: 'Vet visit', vaccine: 'Vaccine', test: 'Test result', fix: 'Spay or neuter', chip: 'Microchip', cost: 'Supplies or other cost', doc: 'Document' };

// Intake steps, in the order that protects the other animals first. Based on
// the intake topics in ASPCApro's shelter training: housing, identification,
// examination, vaccination and parasite control.
export const INTAKE = [
  ['Arrive', [
    ['apart', 'Kept apart from the other pets', 'Own room, bowls, bedding and litter. Wash hands after.'],
    ['photos', 'Photos of face, body and any injury'],
    ['chip', 'Scanned for a microchip', 'Any vet or shelter can scan.'],
    ['owner', 'Looked for an owner', 'Ask neighbors, post in local lost-pet groups.'],
  ]],
  ['Look over', [
    ['weight', 'Weighed'], ['eyes', 'Eyes', '', 1], ['ears', 'Ears', '', 1], ['skin', 'Skin and coat', 'Fleas, ticks, bald spots, wounds.', 1],
    ['teeth', 'Teeth and mouth', '', 1], ['moves', 'Walking and moving', '', 1], ['eats', 'Eating, drinking and stool', '', 1], ['mood', 'Around people and animals', '', 1],
  ]],
  ['Vet', [
    ['vet', 'Vet exam done'], ['stool', 'Checked for worms and parasites'], ['test', 'Tests the vet asked for'],
    ['plan', 'Vaccines and treatments written down', 'Add each one under Care so everyone gets reminded.'], ['fixed', 'Spay or neuter done or booked'],
  ]],
];
export const INTAKE_COUNT = INTAKE.reduce((n, [, s]) => n + s.length, 0);
export const intakeDone = (a) => INTAKE.reduce((n, [, s]) => n + s.filter(([k]) => a[`in.${k}`]).length, 0);

export const logsByPlan = () => {
  const m = new Map();
  for (const d of all('dose')) { if (!m.has(d.plan)) m.set(d.plan, []); m.get(d.plan).push(d); }
  return m;
};
export const here = (a) => a && !STATUS[a.status]?.gone;
const live = (p) => !p.animal || here(one(p.animal));
export const theAgenda = (now) => agenda(all('plan').filter(live), logsByPlan(), now);
export const stateOf = (p, now) => planState(p, all('dose').filter((d) => d.plan === p.id), now);
export function agendaSlots(plans, now, days) {
  const logs = logsByPlan();
  const from = new Date(now.getTime() - 36e5);
  const to = new Date(now.getTime() + days * 864e5);
  return plans.filter((p) => live(p) && !p.stopped).flatMap((plan) => {
    const l = logs.get(plan.id) || [];
    const done = new Set(l.map((x) => x.slot));
    const before = l.filter((x) => x.slot && x.outcome !== 'skipped' && !x.dup && x.slot.split('@').pop().slice(0, 10) < plan.anchor).length;
    return slotsBetween(plan, from, to, before).filter((s) => !done.has(s.id)).map((slot) => ({ plan, slot }));
  });
}
export const doubles = () => all('dose').filter((d) => d.dup && !d.checked);

export const fmtTime = (t) => {
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
export const clock = (iso) => { const d = new Date(iso); return fmtTime(`${d.getHours()}:${d.getMinutes()}`); };
const fmt = (o) => new Intl.DateTimeFormat('en-US', o);
export function fmtDay(day, now = new Date()) {
  const n = daysBetween(dayStr(now), day);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  const d = toDate(day);
  if (n > 1 && n < 7) return fmt({ weekday: 'long' }).format(d);
  return fmt({ month: 'short', day: 'numeric', ...(d.getFullYear() !== now.getFullYear() && { year: 'numeric' }) }).format(d);
}
export const when = (iso) => `${fmtDay(dayStr(new Date(iso)))}, ${clock(iso)}`;
export const money = (n) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n || 0);
export const today = () => dayStr(new Date());

export function age(a) {
  if (!a.born) return '';
  const m = Math.max(0, Math.round(daysBetween(a.born, today()) / 30.44));
  return `about ${m < 24 ? `${m} month${m === 1 ? '' : 's'}` : `${Math.floor(m / 12)} years`}`;
}
/** Turns "about 8 months" at intake into a birth date that keeps aging. */
export const bornFrom = (n, unit) => (n > 0 ? addDays(today(), -Math.round(n * (unit === 'years' ? 365.25 : unit === 'weeks' ? 7 : 30.44))) : null);

export function summary(a) {
  const plans = all('plan').filter((p) => p.animal === a.id);
  const recs = all('record').filter((r) => r.animal === a.id).sort((x, y) => (y.day || '').localeCompare(x.day || ''));
  const w = all('health').filter((h) => h.animal === a.id && h.weight).sort((x, y) => y.at.localeCompare(x.at))[0];
  const L = [`${a.name}${a.code ? ` (No. ${a.code})` : ''}`, [a.sex, a.breed || a.species, age(a), a.color].filter(Boolean).join(', ')];
  const add = (k, v) => v && L.push(`${k}: ${v}`);
  add('Weight', w && `${w.weight} ${w.unit || 'lb'} (${fmtDay(w.at.slice(0, 10))})`);
  add('Microchip', a.chip); add('Spayed or neutered', a.fixed); add('Came in', a.intake && fmtDay(a.intake)); add('Found', a.found);
  add('Allergies and conditions', a.medical); add('Gets along with', a.social); add('Notes', a.story);
  if (plans.length) L.push('', 'Care', ...plans.map((p) => { const s = stateOf(p, new Date()); return `- ${p.name}${p.dose ? `, ${p.dose}` : ''}: ${s.given}${s.total ? ` of ${s.total}` : ''} given${s.next && !p.stopped ? `, next ${fmtDay(s.next.day)}` : ''}${s.last ? `, last ${when(s.last.at)}` : ''}`; }));
  if (recs.length) L.push('', 'Records', ...recs.map((r) => `- ${fmtDay(r.day)}: ${RECORD[r.kind]}${r.what ? `, ${r.what}` : ''}${r.vet ? ` (${r.vet})` : ''}${r.note ? `. ${r.note}` : ''}`));
  return L.join('\n');
}

const cell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; };
/** The register a rescue is usually asked for: who came in, when, what it cost, where they went. */
export function registerCsv() {
  const rows = [['Number', 'Name', 'Species', 'Breed', 'Sex', 'Came in', 'Found', 'Status', 'House', 'Microchip', 'Spayed or neutered', 'Left on', 'Went to', 'Vet visits', 'Doses given', 'Total cost']];
  for (const a of all('animal').sort((x, y) => (x.intake || '').localeCompare(y.intake || ''))) {
    const r = all('record').filter((x) => x.animal === a.id);
    const ps = new Set(all('plan').filter((p) => p.animal === a.id).map((p) => p.id));
    rows.push([a.code, a.name, a.species, a.breed, a.sex, a.intake, a.found, STATUS[a.status]?.t, one(a.house)?.name, a.chip, a.fixed, a.left, a.wentTo, r.filter((x) => x.kind === 'visit').length, all('dose').filter((d) => ps.has(d.plan) && d.outcome !== 'skipped' && !d.dup).length, r.reduce((n, x) => n + (Number(x.cost) || 0), 0).toFixed(2)]);
  }
  return rows.map((r) => r.map(cell).join(',')).join('\r\n');
}
export const houseName = (id) => one(id)?.name || 'No house yet';
export const people = () => S.members.filter((m) => !m.removed);
