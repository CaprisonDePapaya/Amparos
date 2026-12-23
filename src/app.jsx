import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import './style.css';
import vetData from './vets_pr.json';
import { S, useStore, load, openStorage, onChange, all, one, update, remove, claim, setPrefs, setMe, connect, disconnect, sync, syncSoon, call, dismissNote, forget, fileUrl, canKeep, uid } from './store.js';
import * as R from './rules-ui.js';
import { claimId, describe, slotTime, daysBetween } from './engine.js';
import { Icon, Toast, toast, Photo, Thumbs, Sheet, Form, Weights } from './ui.jsx';
import { RescueForm, PlanForm, DoseForm, HealthForm, RecordForm, HouseForm, tapDone, logDose } from './forms.jsx';
import { isApp, onBack, onResume, scheduleReminders, askReminders, shareText, shareFile, Updater } from './native.js';
import { loadSample } from './sample.js';

const DEMO = import.meta.env.MODE === 'demo';
const VERSION = __APP_VERSION__;
const { STATUS, CARE, isDose, AREAS, SEEN, RECORD, INTAKE, nameOfWho: who } = R;

// ---------- small pieces ----------
const Status = ({ s }) => <span class={`tag ${STATUS[s]?.c}`}>{STATUS[s]?.t}</span>;
const Empty = ({ t, children }) => <div class="empty"><p>{t}</p>{children}</div>;
const ago = (t) => { const m = Math.round((Date.now() - t) / 6e4); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };

function Course({ st }) {
  if (!st.total) return null;
  return <div class="course" role="img" aria-label={`${st.given} of ${st.total} done`}>{st.total <= 12 ? Array.from({ length: st.total }, (_, i) => <i key={i} class={i < st.given ? 'on' : ''} />) : <b style={{ width: `${Math.min(100, (st.given / st.total) * 100)}%` }} />}</div>;
}

function Card({ item, go, sheet, late }) {
  const { plan, slot, missed, st } = item;
  const a = one(plan.animal);
  const c = one(claimId(slot.id));
  const mine = c?.by === S.me.id;
  const day = slot.day === R.today() ? '' : `${R.fmtDay(slot.day)}, `;
  return <article class={`card ${late ? 'late' : ''}`}>
    <button class="top" onClick={() => (a ? go({ animal: a.id, tab: 'care' }) : sheet({ k: 'plan', plan }))}>
      {a ? <Photo id={a.photos?.[0]?.id} class="face" /> : <span class="face noimg"><Icon n="list" /></span>}
      <span class="what"><b>{a ? a.name : plan.name}</b><span>{a ? plan.name : CARE[plan.cat]}{plan.dose && `, ${plan.dose}`}</span></span>
      <span class="at">{day}{R.fmtTime(slot.time)}</span>
    </button>
    {plan.how && <p class="how">{plan.how}</p>}
    {missed > 0 && <p class="how warn">{missed} earlier {missed > 1 ? 'ones were' : 'one was'} not logged either.</p>}
    <div class="meta"><span>{R.houseName(a?.house || plan.house)}</span>{st.total && <span>{st.given} of {st.total} done</span>}{plan.who && <span>{who(plan.who)}{plan.who === S.me.id ? 'r job' : "'s job"}</span>}</div>
    <div class="acts">
      <button class="btn" onClick={() => tapDone(item, sheet)}><Icon n="check" s={20} />{isDose(plan.cat) ? 'Given' : 'Done'}</button>
      {!c && <button class="btn line" onClick={() => claim(slot.id)}>I'll do it</button>}
      {mine && <button class="btn on" onClick={() => remove(c.id)}>You're on it</button>}
      {c && !mine && <button class="btn on" onClick={() => sheet({ k: 'takeover', c, slot })}>{who(c.by)} is on it</button>}
      <button class="ib" aria-label="More choices" onClick={() => sheet({ k: 'dose', item })}><Icon n="more" /></button>
    </div>
  </article>;
}

function Sync({ go }) {
  const n = S.outbox.length;
  const t = !S.server ? 'Only on this phone' : S.syncing ? 'Updating' : S.error === 'offline' ? `Offline${n ? `, ${n} to send` : ''}` : S.error ? 'Needs attention' : `Updated ${ago(S.lastSync)}`;
  return <button class={`sync ${S.error || !S.server ? 'off' : ''}`} onClick={() => (S.server && (!S.error || S.error === 'offline') ? sync() : go({ tab: 'more' }))}>{t}</button>;
}

// ---------- Today ----------
function Today({ go, sheet }) {
  const [house, setHouse] = useState(null);
  const now = new Date();
  const ag = R.theAgenda(now);
  const f = (l) => l.filter(({ plan }) => !house || (one(plan.animal)?.house || plan.house) === house);
  const late = f(ag.late), due = f(ag.today), ahead = f(ag.ahead);
  const houses = all('house');
  const done = all('dose').filter((d) => R.today() === new Date(d.at).toLocaleDateString('en-CA') && !d.dup && one(d.plan) && (!house || (one(one(d.plan).animal)?.house || one(d.plan).house) === house)).sort((a, b) => b.at.localeCompare(a.at));
  const animals = all('animal').filter(R.here);
  const homes = animals.filter((a) => a.homeBy && !['staying'].includes(a.status) && (!house || a.house === house)).sort((a, b) => a.homeBy.localeCompare(b.homeBy));
  const left = late.length + due.length;
  const stale = S.server && S.lastSync && Date.now() - S.lastSync > 36e5;
  return <>
    <header class="hero"><div class="row"><p>{new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' }).format(now)}</p><Sync go={go} /></div>
      <h1>{R.doubles().length ? 'Check a double dose' : !animals.length ? 'Who came home?' : left ? `${left} thing${left > 1 ? 's' : ''} to do` : 'All caught up'}</h1>
      {houses.length > 1 && <div class="pick scroll" role="group" aria-label="House"><button aria-pressed={!house} onClick={() => setHouse(null)}>Every house</button>{houses.map((h) => <button key={h.id} aria-pressed={house === h.id} onClick={() => setHouse(h.id)}>{h.name}</button>)}</div>}
    </header>
    <main>
      <Ready />
      {stale && <p class="banner">This phone last heard from the others {ago(S.lastSync)}. Ask before giving a dose.</p>}
      {S.notes.map((n, i) => (n.kind === 'claimed' ? <p class="banner" key={i}>{who(n.first.by)} was already on that one. <button class="link" onClick={() => dismissNote(i)}>OK</button></p> : n.kind === 'rejected' ? <p class="banner" key={i}>One change could not be saved on the server. Check your last entry. <button class="link" onClick={() => dismissNote(i)}>OK</button></p> : null))}
      {R.doubles().map((d) => { const p = one(d.plan); const f1 = one(`dose:${d.slot}`); const a = p && one(p.animal); return p && <article class="card double" key={d.id}><h3><Icon n="alert" />{a ? `${a.name}: ` : ''}{p.name} was logged twice</h3>
        <p>{f1 && `${who(f1.by)}, ${R.when(f1.at)}. `}{who(d.by)}, {R.when(d.at)}.{isDose(p.cat) && ' If both were really given, call your vet now.'}</p>
        <div class="acts"><button class="btn line" onClick={() => remove(d.id)}>It was one dose</button><button class="btn red" onClick={() => { update(d.id, { checked: true, note: 'Given twice' }); if (isDose(p.cat)) go({ tab: 'vets' }); }}>Given twice{isDose(p.cat) && ', find a vet'}</button></div></article>; })}
      {!animals.length && <Empty t="Add the rescue you have now. It takes about a minute."><button class="btn" onClick={() => sheet({ k: 'rescue' })}>Add a rescue</button></Empty>}
      {late.length > 0 && <section><h2 class="redt">Late</h2>{late.map((i) => <Card key={i.slot.id} item={i} go={go} sheet={sheet} late />)}</section>}
      {due.length > 0 && <section><h2>Today</h2>{due.map((i) => <Card key={i.slot.id} item={i} go={go} sheet={sheet} />)}</section>}
      {ahead.length > 0 && <section><h2>Next 7 days</h2><ul class="rows">{ahead.map(({ plan, slot, st }) => <li key={slot.id}><button onClick={() => (plan.animal ? go({ animal: plan.animal, tab: 'care' }) : sheet({ k: 'plan', plan }))}><span><b>{one(plan.animal)?.name || R.houseName(plan.house)}</b><small>{plan.name}{st.total ? `, ${st.given + 1} of ${st.total}` : ''}</small></span><em>{R.fmtDay(slot.day)}</em></button></li>)}</ul></section>}
      {homes.length > 0 && <section><h2>Looking for a home</h2><ul class="rows">{homes.map((a) => { const n = daysBetween(R.today(), a.homeBy); return <li key={a.id}><button onClick={() => go({ animal: a.id })}><span><b>{a.name}</b><small>{STATUS[a.status].t}</small></span><em class={n < 30 ? 'redt' : ''}>{n < 0 ? 'Past the date' : n < 60 ? `${n} days left` : `${Math.round(n / 30.4)} months left`}</em></button></li>; })}</ul></section>}
      {done.length > 0 && <section><h2>Done today</h2><ul class="rows done">{done.map((d) => { const p = one(d.plan); return <li key={d.id}><button onClick={() => sheet({ k: 'log', d })}><span><b>{one(p.animal)?.name || p.name}</b><small>{one(p.animal) ? p.name : ''}{d.outcome === 'skipped' ? ' (skipped)' : ''}</small></span><em>{who(d.by)}, {R.clock(d.at)}</em></button></li>; })}</ul></section>}
      {animals.length > 0 && <button class="link wide" onClick={() => sheet({ k: 'plan' })}>Add a chore that is not for one animal</button>}
    </main>
  </>;
}

// ---------- Animals ----------
function Animals({ go, sheet }) {
  const [show, setShow] = useState('here');
  const [q, setQ] = useState('');
  const as = all('animal').filter((a) => (show === 'here' ? R.here(a) : show === 'gone' ? !R.here(a) : R.here(a) && a.status === show) && `${a.name} ${a.code || ''} ${a.breed || ''} ${a.chip || ''}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name));
  const groups = [...all('house').map((h) => [h, as.filter((a) => a.house === h.id)]), [null, as.filter((a) => !one(a.house))]].filter(([h, l]) => l.length || (h && show === 'here' && !q));
  return <>
    <header class="hero"><div class="row"><h1>Animals</h1><button class="btn" onClick={() => sheet({ k: 'rescue' })}><Icon n="plus" s={20} />Rescue</button></div>
      {all('animal').length > 6 && <input type="search" aria-label="Search animals" placeholder="Name, number or microchip" value={q} onInput={(e) => setQ(e.target.value)} />}
      <div class="pick scroll" role="group" aria-label="Show">{[['here', 'All with us'], ['quarantine', 'Kept apart'], ['treatment', 'In treatment'], ['ready', 'Ready for a home'], ['gone', 'Past']].map(([k, t]) => <button key={k} aria-pressed={show === k} onClick={() => setShow(k)}>{t}</button>)}</div>
    </header>
    <main>
      {!as.length && !groups.length && <Empty t={show === 'here' && !q ? 'No animals yet.' : 'None here.'} />}
      {groups.map(([h, l]) => { const n = h ? all('animal').filter((a) => a.house === h.id && R.here(a)).length : l.length; const full = h?.max && n >= Number(h.max); return <section key={h?.id || 'none'}><h2>{h?.name || 'No house yet'} <small class={full ? 'redt' : ''}>{h?.max ? `${n} of ${h.max}${full ? ', full' : ''}` : n}</small></h2>
        <div class="grid">{l.map((a) => <button class="pet" key={a.id} onClick={() => go({ animal: a.id })}><Photo id={a.photos?.[0]?.id} alt="" /><span><b>{a.name}</b><small>{a.code ? `No. ${a.code}` : a.breed || a.species}</small><Status s={a.status} /></span></button>)}</div>{!l.length && <p class="dim">No animals here.</p>}</section>; })}
      {!all('house').length && all('animal').length > 0 && <button class="btn line" onClick={() => sheet({ k: 'house' })}>Add your houses</button>}
    </main>
  </>;
}

function PlanRow({ p, sheet }) {
  const st = R.stateOf(p);
  const next = st.late.at(-1) || st.next;
  const over = p.stopped || st.complete;
  return <article class={`card plan ${over ? 'over' : ''}`}>
    <div class="phead"><span><small>{CARE[p.cat]}</small><h3>{p.name}</h3></span><button class="link" onClick={() => sheet({ k: 'plan', plan: p })}>Edit</button></div>
    {p.dose && <p class="dose">{p.dose}</p>}{p.how && <p class="how">{p.how}</p>}
    <Course st={st} />
    <dl><div><dt>How often</dt><dd>{describe(p)}{p.mode !== 'asneeded' && p.mode !== 'once' && `, ${(p.times || []).map(R.fmtTime).join(' and ')}`}</dd></div>
      <div><dt>Done</dt><dd>{st.given}{st.total ? ` of ${st.total}` : ''}{st.skipped ? `, ${st.skipped} skipped` : ''}</dd></div>
      <div><dt>{over ? 'Status' : st.late.length ? 'Was due' : 'Next'}</dt><dd class={st.late.length && !over ? 'redt' : ''}>{p.stopped ? 'Stopped' : over ? 'Finished' : p.mode === 'asneeded' ? 'When needed' : next ? `${R.fmtDay(next.day)}, ${R.fmtTime(next.time)}` : ''}</dd></div>
      {st.last && <div><dt>Last</dt><dd>{R.when(st.last.at)}, {who(st.last.by)}</dd></div>}</dl>
    <div class="acts">
      {!over && p.mode === 'asneeded' && <button class="btn" onClick={() => logDose({ plan: p, sheet })}>Log it now</button>}
      {!over && next && st.late.length > 0 && <button class="btn" onClick={() => tapDone({ plan: p, slot: next, missed: st.late.length - 1, st }, sheet)}><Icon n="check" s={20} />{isDose(p.cat) ? 'Given' : 'Done'}</button>}
      {!over && next && !st.late.length && <button class="btn line" onClick={() => sheet({ k: 'dose', item: { plan: p, slot: next, missed: 0, st } })}>Log early</button>}
      <button class="btn line" onClick={() => sheet({ k: 'history', p })}>History</button>
      {(p.stopped || !st.complete) && <button class="btn line" onClick={() => update(p.id, { stopped: p.stopped ? null : true })}>{p.stopped ? 'Start again' : 'Stop'}</button>}
    </div>
  </article>;
}

function Animal({ id, tab, setTab, go, back, sheet }) {
  const a = one(id);
  if (!a) return <main><Empty t="This animal is no longer here."><button class="btn" onClick={back}>Go back</button></Empty></main>;
  const n = R.intakeDone(a);
  const cur = tab || (n < R.INTAKE_COUNT && ['quarantine', 'treatment'].includes(a.status) && n < 4 ? 'intake' : 'care');
  const plans = all('plan').filter((p) => p.animal === id).map((p) => [p, R.stateOf(p)]).sort(([a1, x], [b1, y]) => (!!a1.stopped || x.complete) - (!!b1.stopped || y.complete) || a1.name.localeCompare(b1.name));
  const health = all('health').filter((h) => h.animal === id).sort((x, y) => y.at.localeCompare(x.at));
  const recs = all('record').filter((r) => r.animal === id).sort((x, y) => (y.day || '').localeCompare(x.day || ''));
  const cost = recs.reduce((s, r) => s + (Number(r.cost) || 0), 0);
  const step = (k, v) => update(id, { [`in.${k}`]: v && { v, by: S.me.id, at: new Date().toISOString() } });
  const problems = Object.keys(AREAS).map((k) => health.find((h) => h.area === k)).filter((h) => h && ['bad', 'watch'].includes(h.seen));
  return <>
    <header class="hero animal"><div class="row"><button class="ib" aria-label="Back" onClick={back}><Icon n="back" /></button><span><button class="ib" aria-label="Share a summary" onClick={async () => { try { const m = await shareText(a.name, R.summary(a)); if (m) toast(m); } catch { sheet({ k: 'text', t: R.summary(a) }); } }}><Icon n="share" /></button><button class="btn line" onClick={() => sheet({ k: 'rescue', a })}>Edit</button></span></div>
      <div class="who"><Photo id={a.photos?.[0]?.id} alt={a.name} /><div><h1>{a.name}</h1><p>{[a.sex, a.breed || a.species, R.age(a)].filter(Boolean).join(', ')}</p><Status s={a.status} /></div></div>
      <nav class="tabs" aria-label={a.name}>{[['care', 'Care'], ['intake', `Arrival ${n}/${R.INTAKE_COUNT}`], ['health', 'Health'], ['records', 'Records'], ['about', 'About']].map(([k, t]) => <button key={k} aria-current={cur === k ? 'page' : undefined} onClick={() => setTab(k)}>{t}</button>)}</nav>
    </header>
    <main>
      {a.status === 'quarantine' && <p class="banner blue">Kept apart from the others{a.apartUntil ? ` until ${R.fmtDay(a.apartUntil)}` : ''}. Wash hands and change shoes after.</p>}
      {a.medical && <p class="banner">{a.medical}</p>}
      {cur === 'care' && <>
        <button class="btn" onClick={() => sheet({ k: 'plan', animal: a })}><Icon n="plus" s={20} />Add care</button>
        {!plans.length && <Empty t="Add each medicine, deworming course or visit here. Everyone gets reminded." />}
        {plans.map(([p]) => <PlanRow key={p.id} p={p} sheet={sheet} />)}
      </>}
      {cur === 'intake' && INTAKE.map(([t, steps]) => <section key={t}><h2>{t}</h2><ul class="steps">{steps.map(([k, label, hint, look]) => { const s = a[`in.${k}`]; return <li key={k} class={s ? s.v : ''}>
        <span><b>{label}</b>{hint && !s && <small>{hint}</small>}{s && <small>{s.v === 'bad' ? 'Problem' : 'Done'}, {who(s.by)}, {R.fmtDay(new Date(s.at).toLocaleDateString('en-CA'))}</small>}</span>
        {s ? <button class="link" onClick={() => step(k, null)}>Undo</button> : look ? <><button class="btn line" onClick={() => step(k, 'ok')}>Fine</button><button class="btn line redt" onClick={() => { step(k, 'bad'); sheet({ k: 'health', animal: a, area: { moves: 'injury', eats: 'eating', mood: 'behavior' }[k] || k }); }}>Problem</button></>
          : k === 'weight' ? <button class="btn line" onClick={() => sheet({ k: 'health', animal: a })}>Enter</button> : <button class="btn line" onClick={() => { step(k, 'ok'); if (k === 'vet') sheet({ k: 'record', animal: a }); }}>Done</button>}</li>; })}</ul></section>)}
      {cur === 'health' && <>
        <button class="btn" onClick={() => sheet({ k: 'health', animal: a })}><Icon n="plus" s={20} />Add a check</button>
        {problems.length > 0 && <section><h2>Watching now</h2><div class="pick still">{problems.map((h) => <button key={h.id} onClick={() => sheet({ k: 'health', animal: a, area: h.area })}>{AREAS[h.area]}: {SEEN[h.seen]}</button>)}</div></section>}
        <Weights list={health.filter((h) => h.weight).reverse().filter((h, _, l) => (h.unit || 'lb') === (l.at(-1).unit || 'lb'))} />
        {!health.length && <Empty t="Log eyes, ears, skin and weight, with photos, to see what is getting better." />}
        {health.map((h) => <article class="entry" key={h.id}><div class="phead"><span><h3>{[AREAS[h.area], h.weight && `${h.weight} ${h.unit || 'lb'}`].filter(Boolean).join(', ')}</h3><small>{R.when(h.at)}, {who(h.by)}</small></span>{h.area && <span class={`tag ${{ good: 'green', better: 'green', watch: 'yellow', bad: 'red' }[h.seen]}`}>{SEEN[h.seen]}</span>}</div>{h.note && <p>{h.note}</p>}<Thumbs files={h.files} open={(p) => sheet({ k: 'photo', p })} /><button class="link" onClick={() => sheet({ k: 'health', animal: a, h })}>Edit</button></article>)}
      </>}
      {cur === 'records' && <>
        <button class="btn" onClick={() => sheet({ k: 'record', animal: a })}><Icon n="plus" s={20} />Add a record</button>
        {cost > 0 && <p class="sum">Spent so far <b>{R.money(cost)}</b></p>}
        {!recs.length && <Empty t="Vet visits, vaccines, test results, receipts. A future adopter gets these too." />}
        {recs.map((r) => <article class="entry" key={r.id}><div class="phead"><span><h3>{[RECORD[r.kind], r.what].filter(Boolean).join(': ')}</h3><small>{[R.fmtDay(r.day), r.vet].filter(Boolean).join(', ')}</small></span>{r.cost && <b>{R.money(Number(r.cost))}</b>}</div>{r.note && <p>{r.note}</p>}<Thumbs files={r.files} open={(p) => sheet({ k: 'photo', p })} /><button class="link" onClick={() => sheet({ k: 'record', animal: a, r })}>Edit</button></article>)}
      </>}
      {cur === 'about' && <dl class="about">{[['Number', a.code || (S.server ? 'Coming with the next update' : 'Given once you connect a server')], ['House', R.houseName(a.house)], ['Main person', a.lead ? who(a.lead) : 'Shared'], ['Came in', a.intake && R.fmtDay(a.intake)], ['Found', a.found], ['Needs a home by', a.homeBy && R.fmtDay(a.homeBy)], ['Left on', a.left && R.fmtDay(a.left)], ['Went to', a.wentTo], ['Color', a.color], ['Microchip', a.chip], ['Spayed or neutered', a.fixed || 'Not sure'], ['Gets along with', a.social], ['Story', a.story]].filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
    </main>
  </>;
}

// ---------- Vets ----------
function Vets() {
  const [q, setQ] = useState('');
  const n = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const list = vetData.vets.filter((v) => n(`${v.name} ${v.town} ${v.address}`).includes(n(q))).sort((a, b) => !!b.emergency - !!a.emergency || a.town.localeCompare(b.town) || a.name.localeCompare(b.name));
  return <>
    <header class="hero"><h1>Vets</h1><input type="search" aria-label="Search vets" placeholder="Town or clinic" value={q} onInput={(e) => setQ(e.target.value)} /></header>
    <main><p class="dim">Call before you go. Hours can be out of date.</p>
      {!list.length && <Empty t="No clinic matches that." />}
      {list.slice(0, 60).map((v) => <article class="entry" key={v.id}><div class="phead"><span><h3>{v.name}</h3><small>{[v.address, v.town].filter(Boolean).join(', ')}</small></span>{v.emergency && <span class="tag red">Emergencies</span>}</div>{v.hours && <p class="how">{v.hours}</p>}
        <div class="acts">{v.phone && <a class="btn line" href={`tel:${v.phone.replace(/[^\d+]/g, '')}`}><Icon n="phone" s={18} />{v.phone.replace(/^\+1 /, '')}</a>}<a class="btn line" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${v.name} ${v.town} Puerto Rico`)}`}><Icon n="pin" s={18} />Map</a></div></article>)}
      {list.length > 60 && <p class="dim">{list.length - 60} more. Search by town to see them.</p>}
      <p class="dim">Clinic data © OpenStreetMap contributors, ODbL.</p>
    </main>
  </>;
}

// ---------- Updates ----------
const U = { version: VERSION, tick: () => {} };
const setU = (o) => { Object.assign(U, o); U.tick(); };
async function checkUpdate(quiet) {
  setU({ busy: true, msg: null });
  try { const r = await Updater.check(); setU({ latest: r, msg: r.available || quiet ? null : 'You have the newest version.' }); } catch (e) { if (!quiet) setU({ msg: e.message }); }
  setU({ busy: false });
}
async function installUpdate() {
  setU({ busy: true, pct: 0, msg: null });
  try { await Updater.install(); } catch (e) { setU({ msg: e.message }); }
  setU({ busy: false, pct: null });
}
const Ready = () => (U.latest?.available ? <div class="card"><h3>Version {U.latest.version} is ready</h3>{U.pct != null && <div class="bar"><b style={{ width: `${U.pct * 100}%` }} /></div>}{U.msg && <p class="err">{U.msg}</p>}<div class="acts"><button class="btn" disabled={U.busy} onClick={installUpdate}>{U.pct != null ? 'Downloading' : 'Update now'}</button></div></div> : null);
function Update() {
  if (!isApp) return <p class="dim">Version {VERSION}. {S.server ? 'Updates arrive when the server is updated.' : ''}</p>;
  return <><p>Version {U.version}. The app looks for updates by itself.</p><Ready />{!U.latest?.available && <>{U.msg && <p>{U.msg}</p>}<button class="btn line" disabled={U.busy} onClick={() => checkUpdate()}>{U.busy ? 'Checking' : 'Check for updates'}</button></>}</>;
}

// ---------- More ----------
function More({ sheet }) {
  const me = S.members.find((m) => m.id === S.me.id);
  const share = async (fn) => { if (DEMO) return toast('This works in the real app, not in the sample.'); try { const m = await fn(); if (m) toast(m); } catch { toast('That could not be shared from here.'); } };
  const invite = async (memberId) => {
    try { const { code } = await call('/api/invite', { memberId }); sheet({ k: 'invite', code, name: memberId && S.members.find((m) => m.id === memberId)?.name }); } catch (e) { toast(e.message); }
  };
  const P = S.prefs;
  const Toggle = ({ k, t, h }) => <label class="toggle"><span><b>{t}</b><small>{h}</small></span><input type="checkbox" role="switch" checked={P[k]} onChange={async (e) => { const on = e.target.checked; setPrefs({ [k]: on }); if (on && !(await askReminders())) toast('Reminders are blocked. Allow notifications for Amparo in Android settings.'); }} /></label>;
  return <>
    <header class="hero"><h1>More</h1></header>
    <main>
      <section><h2>People</h2>
        {S.server ? <><ul class="rows">{R.people().map((m) => <li key={m.id}><button onClick={() => (me?.admin || m.id === S.me.id) && sheet({ k: 'member', m, admin: me?.admin })}><span><b>{m.name}{m.id === S.me.id && ' (you)'}</b><small>{m.admin ? 'Organizer' : 'Caregiver'}</small></span></button></li>)}</ul>{me?.admin && <button class="btn" onClick={() => invite()}>Invite someone</button>}</>
          : <><p>Right now everything stays on this phone. Connect the server so all of you share the same list.</p><button class="btn" onClick={() => sheet({ k: 'join' })}>Connect to a server</button></>}
      </section>
      <section><h2>Houses</h2><ul class="rows">{all('house').map((h) => <li key={h.id}><button onClick={() => sheet({ k: 'house', h })}><span><b>{h.name}</b>{h.note && <small>{h.note}</small>}</span><em>{h.max ? `Up to ${h.max}` : ''}</em></button></li>)}</ul><button class="btn line" onClick={() => sheet({ k: 'house' })}>Add a house</button></section>
      <section><h2>Reminders</h2>{isApp ? <><Toggle k="remind" t="When something is due" h="Your jobs and anything open to anyone" /><Toggle k="overdue" t="When something is an hour late" h="No matter whose job it was" />
        {all('house').length > 1 && <><p class="lab">Only for these houses</p><div class="pick">{all('house').map((h) => <button key={h.id} aria-pressed={P.houses.includes(h.id)} onClick={() => setPrefs({ houses: P.houses.includes(h.id) ? P.houses.filter((x) => x !== h.id) : [...P.houses, h.id] })}>{h.name}</button>)}</div><p class="dim">None picked means all of them.</p></>}</> : <p class="dim">Phone reminders work in the Android app.</p>}</section>
      <section><h2>For your rescue application</h2><p>A spreadsheet of every animal: when they came in, vet visits, cost, and where they went.</p><button class="btn line" onClick={() => share(() => shareFile(`amparo-register-${R.today()}.csv`, R.registerCsv(), 'text/csv'))}>Export the register</button></section>
      <section><h2>App updates</h2><Update /></section>
      {S.server && <section><h2>Server</h2><p>{S.server.url}<br /><span class="dim">{S.error ? (S.error === 'offline' ? 'Cannot be reached right now. Your changes are safe on this phone.' : S.error) : `Updated ${ago(S.lastSync)}`}</span></p><div class="acts"><button class="btn line" onClick={() => sync()}>Update now</button><button class="btn line" onClick={() => sheet({ k: 'leave' })}>Disconnect</button></div></section>}
      <section class="credits"><h2>Amparo</h2><p>Created by Christian, Erika and Chris.</p><p class="dim">The arrival steps follow topics from the ASPCA's shelter training. This app keeps track. It does not replace a vet.</p>{!canKeep() && <p class="err">This browser is not saving anything. Use the app or another browser.</p>}</section>
    </main>
  </>;
}

const Join = ({ close, start }) => {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const at = isApp || !location.protocol.startsWith('http') || import.meta.env.DEV ? '' : location.origin;
  return <Form title="Connect to your server" onClose={close} save={busy ? 'Connecting' : 'Connect'} value={{ name: S.me?.name || '', url: S.server?.url || at, code: '' }}
    fields={[err && { note: err }, { k: 'name', t: 'Your name', need: 'Enter your name, so others know who did what.', cap: 'words' }, { k: 'url', t: 'Server address', ph: 'For example 100.90.10.5:8787', cap: 'none', need: 'Enter the address from your invite.' }, { k: 'code', t: 'Invite or setup code', cap: 'characters', need: 'Enter the code.', hint: 'The very first person uses the setup code from the server.' }]}
    onSave={async (d) => { if (busy) return; setBusy(true); setErr(null); try { await connect(d); close(); start?.(); toast('Connected.'); } catch (e) { setErr(e.message); setBusy(false); } }} />;
};

function Welcome({ sheet }) {
  return <div class="welcome"><div><Icon n="paw" s={72} /><h1>Amparo</h1><p>One shared list for every rescue, in every house.</p></div>
    <div><button class="btn" onClick={() => sheet({ k: 'join' })}>I have a code</button><button class="btn line" onClick={() => sheet({ k: 'name' })}>Start on this phone</button><p>You can start alone and connect the others later. Nothing you enter is lost.</p></div></div>;
}

function LogSheet({ d, close }) {
  const p = one(d.plan);
  return <Sheet title={`${one(p?.animal)?.name || ''} ${p?.name || ''}`.trim()} onClose={close}><dl class="about"><div><dt>{d.outcome === 'skipped' ? 'Skipped by' : 'Done by'}</dt><dd>{who(d.by)}{d.logged && d.logged !== d.by && `, logged by ${who(d.logged)}`}</dd></div><div><dt>When</dt><dd>{R.when(d.at)}</dd></div>{d.slot && <div><dt>Was due</dt><dd>{R.when(slotTime(d.slot).toISOString())}</dd></div>}{d.note && <div><dt>Note</dt><dd>{d.note}</dd></div>}</dl><button class="btn line redt" onClick={() => { remove(d.id); close(); toast('Removed. It is back on the list.'); }}>This was a mistake, remove it</button></Sheet>;
}
function Viewer({ p, close }) {
  const [u, set] = useState(null);
  const [bad, setBad] = useState(false);
  useEffect(() => { fileUrl(p.id).then(set).catch(() => setBad(true)); }, []);
  return <div class="viewer" role="dialog" aria-label="Photo" onClick={close}><button class="ib" aria-label="Close"><Icon n="x" /></button>{bad ? <p>This file has not arrived yet. Try again when the server can be reached.</p> : !u ? null : p.pdf ? <a class="btn" href={u} download="document.pdf" onClick={(e) => e.stopPropagation()}>Open the PDF</a> : <img src={u} alt="" />}</div>;
}

function Sheets({ s, close, sheet, go }) {
  const p = { close, sheet };
  if (s.k === 'rescue') return <RescueForm a={s.a} {...p} done={(id) => go(id ? { animal: id, tab: 'intake' } : { tab: 'animals' })} />;
  if (s.k === 'plan') return <PlanForm {...s} {...p} />;
  if (s.k === 'dose') return <DoseForm {...s} {...p} />;
  if (s.k === 'health') return <HealthForm {...s} {...p} />;
  if (s.k === 'record') return <RecordForm {...s} {...p} />;
  if (s.k === 'house') return <HouseForm h={s.h} close={close} />;
  if (s.k === 'join') return <Join {...p} />;
  if (s.k === 'log') return <LogSheet d={s.d} close={close} />;
  if (s.k === 'photo') return <Viewer p={s.p} close={close} />;
  if (s.k === 'name') return <Form title="Your name" value={{}} onClose={close} save="Start" fields={[{ k: 'name', t: 'What should others see', need: 'Enter your name.', cap: 'words' }]} onSave={({ name }) => { setMe({ id: uid(), name }); close(); }} />;
  if (s.k === 'text') return <Sheet title="Summary" onClose={close}><pre>{s.t}</pre></Sheet>;
  if (s.k === 'takeover') return <Sheet title={`${who(s.c.by)} is on it`} onClose={close} foot={<button class="btn" onClick={() => { claim(s.slot.id, true); close(); }}>Take over</button>}><p>Since {R.when(s.c.at)}. Check with {who(s.c.by)} first so it is not done twice.</p></Sheet>;
  if (s.k === 'history') { const l = all('dose').filter((d) => d.plan === s.p.id).sort((a, b) => b.at.localeCompare(a.at)); return <Sheet title={`${s.p.name} history`} onClose={close}>{l.length ? <ul class="rows">{l.slice(0, 200).map((d) => <li key={d.id}><button onClick={() => sheet({ k: 'log', d })}><span><b>{R.when(d.at)}</b><small>{[who(d.by), d.outcome === 'skipped' && 'skipped', d.dup && 'second log', d.note].filter(Boolean).join(', ')}</small></span></button></li>)}</ul> : <Empty t="Nothing logged yet." />}</Sheet>; }
  if (s.k === 'invite') { const text = `Join our rescue list on Amparo.\nServer: ${S.server.url}\nCode: ${s.code}\nThe code works once, for 7 days.`; return <Sheet title={s.name ? `New phone for ${s.name}` : 'Invite'} onClose={close} foot={<button class="btn" onClick={async () => { try { const m = await shareText('Amparo invite', text); if (m) toast(m); } catch { toast('Copy the code by hand.'); } }}>Send it</button>}><p class="code">{s.code}</p><p>Server address: <b>{S.server.url}</b></p><p class="dim">Works once, for 7 days. Anyone with it can see and change everything here.</p></Sheet>; }
  if (s.k === 'leave') return <Sheet title="Disconnect this phone?" onClose={close} foot={<button class="btn red" onClick={async () => { await disconnect(); close(); }}>Disconnect</button>}><p>You will need a new invite to come back.{S.outbox.length > 0 && ` ${S.outbox.length} changes have not been sent yet.`} What is on this phone stays on it.</p></Sheet>;
  if (s.k === 'member') {
    const post = async (b) => { try { S.members = (await call('/api/member', { id: s.m.id, ...b })).members; close(); syncSoon(0); } catch (e) { toast(e.message); } };
    const other = s.m.id !== S.me.id;
    return <Form title={s.m.name} value={{ ...s.m, admin: s.m.admin ? 'yes' : 'no' }} onClose={close} fields={[{ k: 'name', t: 'Name', need: 'Enter a name.' }, s.admin && { k: 'admin', t: 'Can invite and remove people', type: 'pick', options: [['yes', 'Yes, organizer'], ['no', 'No']] }]} onSave={(d) => post({ name: d.name, ...(s.admin && { admin: d.admin === 'yes' }) })} deleteText={`Remove ${s.m.name}`} onDelete={s.admin && other && (() => post({ removed: true }))} />;
  }
  return null;
}

// ---------- shell ----------
function Root() {
  useStore();
  const [nav, setNav] = useState([{ tab: 'today' }]);
  const [sh, setSh] = useState(null);
  const [, tick] = useState(0);
  U.tick = () => tick((n) => n + 1);
  const cur = nav.at(-1);
  const go = (to) => { setSh(null); setNav((n) => (to.animal ? [...n.filter((x) => !x.animal), to] : [to])); scrollTo(0, 0); };
  const back = () => { setNav((n) => (n.length > 1 ? n.slice(0, -1) : [{ tab: 'animals' }])); scrollTo(0, 0); };
  const sheet = (s) => setSh({ ...s, key: Math.random() });
  useEffect(() => {
    const t = setInterval(() => { tick((n) => n + 1); if (!document.hidden) sync(); }, 30000);
    const v = () => { if (!document.hidden) { tick((n) => n + 1); sync(); } };
    document.addEventListener('visibilitychange', v);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', v); };
  }, []);
  // The phone's back button closes the sheet, then the page, then leaves.
  Root.back = () => { if (sh) { setSh(null); return true; } if (cur.animal) { back(); return true; } if (cur.tab !== 'today') { go({ tab: 'today' }); return true; } return false; };
  if (!S.me) return <><Welcome sheet={sheet} />{sh && <Sheets key={sh.key} s={sh} close={() => setSh(null)} sheet={sheet} go={go} />}<Toast /></>;
  const late = R.theAgenda(new Date()).late.length + R.doubles().length;
  return <>
    <div class="page" key={cur.animal || cur.tab}>
      {DEMO && <p class="demo">Sample animals. Tap anything, nothing is real.</p>}
      {cur.animal ? <Animal id={cur.animal} tab={cur.tab} setTab={(tab) => setNav((n) => [...n.slice(0, -1), { ...cur, tab }])} go={go} back={back} sheet={sheet} />
        : cur.tab === 'today' ? <Today go={go} sheet={sheet} /> : cur.tab === 'animals' ? <Animals go={go} sheet={sheet} /> : cur.tab === 'vets' ? <Vets /> : <More sheet={sheet} />}
    </div>
    <nav class="bottom" aria-label="Main">{[['today', 'list', 'Today'], ['animals', 'paw', 'Animals'], ['vets', 'cross', 'Vets'], ['more', 'more', 'More']].map(([k, i, t]) => <button key={k} aria-current={(cur.animal ? 'animals' : cur.tab) === k ? 'page' : undefined} onClick={() => go({ tab: k })}><Icon n={i} />{t}{k === 'today' && late > 0 && <i>{late}</i>}</button>)}</nav>
    {sh && <Sheets key={sh.key} s={sh} close={() => setSh(null)} sheet={sheet} go={go} />}
    <Toast />
  </>;
}

await openStorage(DEMO ? 'amparo-demo' : 'amparo');
await load();
if (DEMO) { await forget(); await loadSample(); }
render(<Root />, document.getElementById('app'));
onBack(() => Root.back());
let looked = 0;
const look = () => { if (isApp && !U.busy && Date.now() - looked > 6 * 36e5) { looked = Date.now(); checkUpdate(true); } };
if (isApp) Updater.info().then((i) => setU({ version: i.version })).catch(() => {});
look();
onResume(() => { sync(); look(); });
onChange(scheduleReminders);
scheduleReminders();
if (S.me && isApp) askReminders();
sync();
navigator.storage?.persist?.().catch(() => {});
