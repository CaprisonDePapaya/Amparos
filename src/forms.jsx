import { useState } from 'preact/hooks';
import { S, all, one, create, update, remove, claim } from './store.js';
import { STATUS, CARE, isDose, AREAS, SEEN, RECORD, today, bornFrom, logsByPlan, stateOf, when, nameOfWho } from './rules-ui.js';
import { doseId, claimId, doseWarning, daysLate, addDays, dayStr } from './engine.js';
import { Form, toast } from './ui.jsx';

const opts = (o) => Object.entries(o).map(([k, v]) => [k, v.t || v]);
const positive = (m) => (x) => (x && !(Number(x) > 0) ? m : null);

export function RescueForm({ a, close, done }) {
  const isNew = !a;
  const fields = (v) => [
    { k: 'photos', t: 'Photo', type: 'photos', one: true },
    { k: 'name', t: 'Name', need: 'Give them a name, even a temporary one.' },
    { k: 'species', t: 'Kind of animal', type: 'pick', options: [['Dog', 'Dog'], ['Cat', 'Cat'], ['Other', 'Other']] },
    { k: 'sex', t: 'Sex', type: 'pick', options: [['Male', 'Male'], ['Female', 'Female']], none: 'Not sure' },
    isNew ? { k: 'ageN', t: 'Age, your best guess', type: 'num', ph: 'For example 8', check: positive('Enter a number above 0.') } : { k: 'born', t: 'Born around', type: 'date' },
    isNew && v.ageN && { k: 'ageU', t: 'Age in', type: 'pick', options: [['weeks', 'Weeks'], ['months', 'Months'], ['years', 'Years']] },
    { k: 'breed', t: 'Breed or mix' }, { k: 'color', t: 'Color and markings' },
    { k: 'intake', t: 'Came in on', type: 'date', need: 'Pick the day they came in.' },
    { k: 'found', t: 'Where they were found', hint: 'Street, town and how. An owner or a shelter may ask.' },
    { k: 'house', t: 'House they are in', type: 'house', none: 'Not set' },
    { k: 'lead', t: 'Main person looking after them', type: 'person', none: 'Shared' },
    { k: 'status', t: 'Status', type: 'pick', options: opts(STATUS).filter(([k]) => !isNew || !STATUS[k].gone) },
    v.status === 'quarantine' && { k: 'apartUntil', t: 'Keep apart until', type: 'date', hint: 'Ask your vet how long.' },
    STATUS[v.status]?.gone && { k: 'left', t: 'Date', type: 'date', need: 'Pick the date.' },
    ['adopted', 'transferred'].includes(v.status) && { k: 'wentTo', t: 'Who they went to', hint: 'Name and how to reach them.' },
    !['staying', 'adopted', 'transferred', 'died'].includes(v.status) && { k: 'homeBy', t: 'Needs a home by', type: 'date' },
    !isNew && { k: 'chip', t: 'Microchip number' },
    !isNew && { k: 'fixed', t: 'Spayed or neutered', type: 'pick', options: [['Yes', 'Yes'], ['No', 'No'], ['Booked', 'Booked']], none: 'Not sure' },
    { k: 'medical', t: 'Allergies and conditions', type: 'area' },
    { k: 'social', t: 'Gets along with', type: 'area', hint: 'Dogs, cats, kids. What sets them off.' },
    { k: 'story', t: 'Story and notes', type: 'area' },
  ];
  return <Form title={isNew ? 'New rescue' : `Edit ${a.name}`} fields={fields} save={isNew ? 'Add rescue' : 'Save'}
    value={a || { species: 'Dog', ageU: 'months', intake: today(), left: null, status: 'quarantine', house: all('house').length === 1 ? all('house')[0].id : null }}
    onClose={close}
    onDelete={a && (() => { for (const r of [...S.view.values()]) if (r.animal === a.id || (r.type === 'dose' && one(r.plan)?.animal === a.id)) remove(r.id); remove(a.id); close(); done?.(null); toast(`${a.name} was deleted.`); })}
    deleteText="Delete this animal and all its history"
    onSave={({ ageN, ageU, ...d }) => {
      if (isNew && ageN) d.born = bornFrom(Number(ageN), ageU || 'months');
      close();
      if (a) update(a.id, d); else { for (const k in d) if (d[k] == null) delete d[k]; done?.(create('animal', d)); toast(`${d.name} is in. Go through the arrival steps next.`); }
    }} />;
}

export function PlanForm({ plan, animal, cat, close }) {
  const st = plan && stateOf(plan);
  const has = !!st?.last;
  const fields = (v) => {
    const dose = isDose(v.cat);
    return [
      { k: 'cat', t: 'What kind of care', type: 'pick', options: opts(CARE) },
      { k: 'name', t: dose ? 'Name of the medicine or treatment' : 'What needs doing', need: 'Give it a name.' },
      !animal && !plan?.animal && { k: 'house', t: 'House', type: 'house', none: 'Any' },
      dose && { k: 'dose', t: 'Dose, exactly as the vet wrote it', ph: 'For example 1 tablet, 2.5 mL', hint: 'Copy it from the label or the vet. Never guess from weight.' },
      { k: 'how', t: dose ? 'How to give it' : 'Details', type: 'area' },
      dose && { k: 'vet', t: 'Vet who ordered it' },
      { k: 'mode', t: 'How often', type: 'pick', options: [['once', 'Once'], ['daily', 'Every day'], ['interval', 'Every few days or weeks'], ['asneeded', 'As needed']] },
      v.mode === 'interval' && { k: 'every', t: 'Days between', type: 'num', ph: 'For example 14', need: 'How many days between each time?', check: (x) => (Number.isInteger(Number(x)) && Number(x) > 0 ? null : 'Enter whole days, like 14.') },
      v.mode !== 'asneeded' && { k: 'anchor', t: has ? 'Next date' : v.mode === 'once' ? 'Date' : 'First date', type: 'date', need: 'Pick a date.', hint: has ? 'Everything already logged stays in the history.' : undefined },
      v.mode !== 'asneeded' && { k: 'times', t: 'Time', type: 'times' },
      ['daily', 'interval'].includes(v.mode) && { k: 'total', t: 'How many in total', type: 'num', ph: 'Leave empty if it keeps going', hint: has ? `${st.given} already done. Count those too.` : 'For example 3 for a three-dose deworming.', check: (x) => (!x || (Number.isInteger(Number(x)) && Number(x) > 0) ? null : 'Enter a whole number.') },
      { k: 'who', t: 'Whose job is it', type: 'person', none: 'Anyone' },
    ];
  };
  // Once there is history, the schedule restarts from the next open date.
  const value = plan ? { ...plan, anchor: has && st.open[0] ? st.open[0].day : plan.anchor } : { cat: cat || 'med', mode: 'daily', anchor: today(), times: ['09:00'] };
  return <Form title={plan ? 'Edit care' : animal ? `Care for ${animal.name}` : 'New chore'} fields={fields} value={value} onClose={close}
    onDelete={plan && (() => { all('dose').filter((d) => d.plan === plan.id).forEach((d) => remove(d.id)); remove(plan.id); close(); toast('Deleted.'); })}
    deleteText="Delete this and its history"
    onSave={(d) => {
      if (d.mode === 'once') d.times = (d.times || ['09:00']).slice(0, 1);
      d.times = d.times?.length ? [...new Set(d.times)].sort() : ['09:00'];
      if (!['daily', 'interval'].includes(d.mode)) d.total = null;
      if (d.mode !== 'interval') d.every = null;
      close();
      if (plan) update(plan.id, d); else {
        if (animal) d.animal = animal.id;
        for (const k in d) if (d[k] == null) delete d[k];
        create('plan', d);
      }
      toast(plan ? 'Saved.' : 'Added. Everyone will see it when it is due.');
    }} />;
}

/** Logs one dose. Re-reads what is known right now, not when the button was drawn. */
export function logDose({ plan, slot, outcome = 'given', who, note, at, sheet }) {
  const id = slot ? doseId(slot.id) : undefined;
  if (id && one(id)) { const d = one(id); toast(`${nameOfWho(d.by)} already logged this, ${when(d.at)}.`); return; }
  const time = at || new Date().toISOString();
  const rec = { plan: plan.id, slot: slot?.id || null, by: who || S.me.id, at: time, outcome, ...(note && { note }) };
  if (!rec.slot) delete rec.slot;
  const rid = create('dose', rec, id);
  if (slot && one(claimId(slot.id))) remove(claimId(slot.id));
  const late = slot && outcome === 'given' ? daysLate(plan, slot, new Date(time)) : 0;
  const more = late && stateOf(plan).next;
  if (more) toast(`Logged ${late} day${late > 1 ? 's' : ''} late. The next one may need to move.`, { t: 'Change date', go: () => sheet({ k: 'plan', plan: one(plan.id) }) });
  else toast(outcome === 'skipped' ? 'Marked as skipped.' : 'Done. Everyone can see it.', { t: 'Undo', go: () => remove(rid) });
}
export function tapDone(item, sheet) {
  const w = isDose(item.plan.cat) && doseWarning(item.plan, logsByPlan().get(item.plan.id) || [], item.slot);
  if (w || item.missed) sheet({ k: 'dose', item });
  else logDose({ ...item, sheet });
}

export function DoseForm({ item, close, sheet }) {
  const { plan, slot, missed } = item;
  const [warn] = useState(() => isDose(plan.cat) && doseWarning(plan, logsByPlan().get(plan.id) || [], slot));
  const a = one(plan.animal);
  const h = warn && (warn.hours < 1 ? `${Math.max(1, Math.round(warn.hours * 60))} minutes` : `${Math.round(warn.hours)} hour${Math.round(warn.hours) === 1 ? '' : 's'}`);
  const now = new Date();
  const local = `${dayStr(now)}T${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  return <Form title={`${a ? `${a.name}: ` : ''}${plan.name}`} onClose={close} save={warn ? 'Log it anyway' : 'Log it'}
    value={{ outcome: 'given', who: S.me.id, at: local }}
    fields={(v) => [
      warn && { note: `The last dose was only ${h} ago, by ${nameOfWho(warn.last.by)}. If you have not given this one yet, wait and ask the vet.` },
      missed > 0 && isDose(plan.cat) && { note: `${missed} earlier dose${missed > 1 ? 's were' : ' was'} never logged. Do not give extra to catch up unless the vet says so.` },
      { k: 'outcome', t: 'What happened', type: 'pick', options: [['given', isDose(plan.cat) ? 'Given' : 'Done'], ['skipped', 'Skipped or refused']] },
      { k: 'who', t: 'By', type: 'person' },
      v.outcome !== 'skipped' && { k: 'at', t: 'When', type: 'datetime-local', need: 'Pick a time.', check: (x) => (new Date(x) > Date.now() + 6e4 ? 'That is in the future.' : null) },
      { k: 'note', t: 'Note', type: 'area', hint: 'Spat it out, threw up, felt better.' },
    ]}
    onSave={(d) => { close(); logDose({ plan, slot, outcome: d.outcome, who: d.who || S.me.id, note: d.note, at: d.at ? new Date(d.at).toISOString() : undefined, sheet }); }} />;
}

export function HealthForm({ animal, h, area, close }) {
  return <Form title={h ? 'Edit check' : `Check on ${animal.name}`} onClose={close} value={h || { area: area || null, seen: area ? 'bad' : 'good', unit: 'lb' }}
    fields={(v) => [
      { k: 'area', t: 'What did you check', type: 'pick', options: opts(AREAS), none: 'Just weight', check: (x, o) => (x || o.weight ? null : 'Pick something, or enter a weight.') },
      v.area && { k: 'seen', t: 'How does it look', type: 'pick', options: opts(SEEN) },
      { k: 'weight', t: 'Weight', type: 'num', check: positive('Enter a number above 0.') },
      v.weight && { k: 'unit', t: 'Weight in', type: 'pick', options: [['lb', 'Pounds'], ['kg', 'Kilos']] },
      { k: 'note', t: 'What you saw', type: 'area' },
      { k: 'files', t: 'Photos', type: 'photos', hint: 'Same angle each time makes it easy to compare.' },
    ]}
    onDelete={h && (() => { remove(h.id); close(); })}
    onSave={(d) => {
      close();
      if (h) return update(h.id, d);
      for (const k in d) if (d[k] == null) delete d[k];
      create('health', { ...d, animal: animal.id, by: S.me.id, at: new Date().toISOString() });
      if (d.weight && !animal['in.weight']) update(animal.id, { 'in.weight': { v: 'ok', by: S.me.id, at: new Date().toISOString() } });
      toast('Saved to the health log.');
    }} />;
}

export function RecordForm({ animal, r, close }) {
  return <Form title={r ? 'Edit record' : 'Add a record'} onClose={close} value={r || { kind: 'visit', day: today() }}
    fields={(v) => [
      { k: 'kind', t: 'Kind', type: 'pick', options: opts(RECORD) },
      { k: 'day', t: 'Date', type: 'date', need: 'Pick a date.' },
      { k: 'what', t: v.kind === 'vaccine' ? 'Which vaccine' : v.kind === 'visit' ? 'Reason for the visit' : v.kind === 'chip' ? 'Microchip number' : 'What was it' },
      v.kind !== 'cost' && { k: 'vet', t: 'Vet or clinic' },
      { k: 'cost', t: 'Cost in dollars', type: 'num' },
      !r && ['vaccine', 'visit'].includes(v.kind) && { k: 'next', t: v.kind === 'vaccine' ? 'Booster due' : 'Next visit', type: 'date', hint: 'Adds a reminder for everyone.' },
      { k: 'note', t: 'Notes', type: 'area' },
      { k: 'files', t: 'Papers and photos', type: 'photos' },
    ]}
    onDelete={r && (() => { remove(r.id); close(); })}
    onSave={({ next, ...d }) => {
      close();
      if (r) return update(r.id, d);
      for (const k in d) if (d[k] == null) delete d[k];
      create('record', { ...d, animal: animal.id, by: S.me.id });
      if (d.kind === 'chip' && d.what) update(animal.id, { chip: d.what });
      if (d.kind === 'fix') update(animal.id, { fixed: 'Yes' });
      if (next) create('plan', { animal: animal.id, cat: d.kind === 'vaccine' ? 'vaccine' : 'vet', name: d.kind === 'vaccine' ? `${d.what || 'Vaccine'} booster` : 'Vet visit', mode: 'once', anchor: next, times: ['09:00'] });
      toast(next ? 'Saved, with a reminder.' : 'Saved.');
    }} />;
}

export const HouseForm = ({ h, close }) => <Form title={h ? 'Edit house' : 'Add a house'} onClose={close} value={h || {}}
  fields={[{ k: 'name', t: 'Name', need: 'Give the house a name.', ph: "For example Chris's house" }, { k: 'max', t: 'Most animals it can care for', type: 'num', hint: 'Agree on this with everyone who lives there.', check: (x) => (!x || Number.isInteger(Number(x)) ? null : 'Enter a whole number.') }, { k: 'note', t: 'Notes', type: 'area' }]}
  onDelete={h && (() => { all('animal').filter((a) => a.house === h.id).forEach((a) => update(a.id, { house: null })); remove(h.id); close(); })}
  onSave={(d) => { close(); if (h) return update(h.id, d); for (const k in d) if (d[k] == null) delete d[k]; create('house', d); }} />;
export { claim, addDays };
