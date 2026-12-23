// Made-up animals for the demo page and for tests.
import { create, setMe, S, saveFile, update } from './store.js';
import { today } from './rules.js';
import { addDays, doseId, slotId } from './engine.js';

const pic = (bg, fur, ear, cat) => new Promise((ok) => {
  const c = document.createElement('canvas'); c.width = c.height = 480;
  const x = c.getContext('2d');
  const dot = (X, Y, r, r2, f, a = 0) => { x.fillStyle = f; x.beginPath(); x.ellipse(X, Y, r, r2, a, 0, 7); x.fill(); };
  x.fillStyle = bg; x.fillRect(0, 0, 480, 480);
  dot(240, 500, 170, 150, fur);
  if (cat) { x.fillStyle = fur; for (const s of [-1, 1]) { x.beginPath(); x.moveTo(240 + s * 30, 140); x.lineTo(240 + s * 128, 50); x.lineTo(240 + s * 132, 210); x.fill(); } } else for (const s of [-1, 1]) dot(240 + s * 128, 210, 44, 100, ear, s * -0.25);
  dot(240, 225, 132, 122, fur); if (!cat) dot(240, 285, 66, 54, '#fff4e2');
  for (const s of [-1, 1]) { dot(240 + s * 52, 210, 15, 17, '#201a17'); dot(240 + s * 52 + 5, 204, 5, 5, '#fff'); }
  dot(240, cat ? 252 : 262, cat ? 12 : 24, cat ? 9 : 17, '#201a17');
  x.strokeStyle = '#201a17'; x.lineWidth = 6; x.lineCap = 'round'; x.beginPath(); x.arc(218, cat ? 268 : 288, 22, 0.1, 2.6); x.stroke(); x.beginPath(); x.arc(262, cat ? 268 : 288, 22, 0.5, 3); x.stroke();
  c.toBlob(ok, 'image/jpeg', 0.85);
});

export async function loadSample() {
  const t = today();
  setMe({ id: 'me', name: 'Ana' });
  S.members = [{ id: 'me', name: 'Ana', admin: true }, { id: 'leo', name: 'Leo' }, { id: 'sam', name: 'Sam' }, { id: 'mia', name: 'Mia' }].map((m) => ({ removed: false, admin: false, ...m }));
  const h1 = create('house', { name: 'Blue house', max: '5' }), h2 = create('house', { name: "Leo's house", max: '4' });
  const photo = async (...a) => [{ id: await saveFile(await pic(...a)) }];
  const iso = (d, h, m = 0) => { const [y, mo, da] = addDays(t, d).split('-').map(Number); return new Date(y, mo - 1, da, h, m).toISOString(); };
  const ok = (v = 'ok', by = 'leo') => ({ v, by, at: iso(-2, 18) });
  const coco = create('animal', { name: 'Coco', species: 'Dog', sex: 'Male', breed: 'Sato mix', color: 'Brown with a white chin', born: addDays(t, -240), intake: addDays(t, -2), found: 'By the road near the beach', house: h2, lead: 'leo', status: 'quarantine', apartUntil: addDays(t, 12), homeBy: addDays(t, 150), social: 'Calm with people. Not tested with cats yet.', photos: await photo('#8fc7e8', '#a5673f', '#6f4025'), 'in.apart': ok(), 'in.photos': ok(), 'in.chip': ok(), 'in.weight': ok(), 'in.eyes': ok(), 'in.ears': ok('bad') });
  const luna = create('animal', { name: 'Luna', species: 'Cat', sex: 'Female', color: 'Gray', born: addDays(t, -900), intake: addDays(t, -70), house: h1, lead: 'me', status: 'ready', homeBy: addDays(t, 24), fixed: 'Yes', photos: await photo('#f7b8c4', '#8c8f98', '', true) });
  const toby = create('animal', { name: 'Toby', species: 'Dog', sex: 'Male', breed: 'Terrier mix', born: addDays(t, -2900), intake: addDays(t, -400), house: h1, status: 'staying', photos: await photo('#b9dba0', '#e0b36a', '#a87434') });
  const D = (plan, day, time, by, at) => create('dose', { plan, slot: slotId(plan, addDays(t, day), time), by, at: at || iso(day, Number(time.slice(0, 2)), 12), outcome: 'given' }, doseId(slotId(plan, addDays(t, day), time)));
  const now = new Date();
  const early = `${String(Math.max(0, now.getHours() - 3)).padStart(2, '0')}:00`, soon = `${String(Math.min(23, now.getHours() + 1)).padStart(2, '0')}:30`;
  const ear = create('plan', { animal: coco, cat: 'ears', name: 'Ear drops', dose: '4 drops, both ears', how: 'Clean first, then massage the base of the ear.', vet: 'Sample Clinic', mode: 'daily', anchor: addDays(t, -2), times: [early], total: '10', who: 'leo' });
  D(ear, -2, early, 'leo'); D(ear, -1, early, 'mia');
  const dw = create('plan', { animal: coco, cat: 'deworm', name: 'Dewormer', dose: '1 tablet', how: 'Hide it in wet food.', mode: 'interval', every: '14', anchor: addDays(t, -14), times: [soon], total: '3' });
  D(dw, -14, soon, 'leo');
  create('plan', { animal: luna, cat: 'vet', name: 'Check-up before adoption', mode: 'once', anchor: addDays(t, 3), times: ['10:00'], who: 'me' });
  const hp = create('plan', { animal: toby, cat: 'med', name: 'Joint chew', dose: '1 chew', mode: 'daily', anchor: addDays(t, -1), times: ['00:05'] });
  D(hp, -1, '00:05', 'sam'); D(hp, 0, '00:05', 'sam', new Date(Math.max(new Date().setHours(0, 6, 0, 0), now - 36e5 * 2)).toISOString());
  create('plan', { house: h1, cat: 'chore', name: 'Wash bedding', mode: 'interval', every: '7', anchor: addDays(t, 2), times: ['17:00'] });
  for (const [d, w] of [[-2, '27.4'], [0, '28.1']]) create('health', { animal: coco, weight: w, unit: 'lb', by: 'leo', at: iso(d, 8) });
  create('health', { animal: coco, area: 'ears', seen: 'bad', note: 'Red inside, brown wax, scratching a lot.', by: 'leo', at: iso(-2, 18) });
  create('health', { animal: coco, area: 'skin', seen: 'watch', note: 'Small bald spot on the left hip.', by: 'mia', at: iso(-1, 9) });
  create('record', { animal: coco, kind: 'visit', day: addDays(t, -2), what: 'First exam', vet: 'Sample Clinic', cost: '65', note: 'Ear infection. Recheck in 10 days.', by: 'leo' });
  return { coco, luna, toby };
}
