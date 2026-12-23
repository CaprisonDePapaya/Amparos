// Care schedule engine. Pure functions, no storage and no screen code, so it
// can be tested on its own.
//
// A "plan" is anything that has to be done for an animal: a medicine, a
// deworming course, wound care, a vet visit, or a chore. It produces "slots"
// (one per time it is due). A slot's id is built only from the plan and its
// date and time, so two phones that are offline still agree on which dose
// they are talking about.

export const pad = (n) => String(n).padStart(2, '0');
export const dayStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const toDate = (day, time = '00:00') => {
  const [y, m, d] = day.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  return new Date(y, m - 1, d, h, mi);
};
export const addDays = (day, n) => {
  const d = toDate(day);
  d.setDate(d.getDate() + n);
  return dayStr(d);
};
export const daysBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / 864e5);

export const slotId = (planId, day, time) => `${planId}@${day}T${time}`;
export const slotTime = (slot) => {
  const s = slot.slice(slot.lastIndexOf('@') + 1);
  return toDate(s.slice(0, 10), s.slice(11, 16));
};
export const doseId = (slot) => `dose:${slot}`;
export const claimId = (slot) => `claim:${slot}`;

const times = (p) => (p.times?.length ? [...p.times].sort() : ['09:00']);
const step = (p) => (p.mode === 'interval' ? Math.max(1, Number(p.every) || 1) : 1);

/** Every slot of a plan with from <= time <= to, oldest first. */
export function slotsBetween(plan, from, to, givenBeforeAnchor = 0) {
  if (!plan.anchor || plan.mode === 'asneeded') return [];
  const ts = times(plan);
  const make = (day, time) => ({ id: slotId(plan.id, day, time), day, time, at: toDate(day, time) });
  if (plan.mode === 'once') {
    const s = make(plan.anchor, ts[0]);
    return s.at >= from && s.at <= to ? [s] : [];
  }
  const every = step(plan);
  const max = plan.total ? Math.max(0, Number(plan.total) - givenBeforeAnchor) : Infinity;
  // Jump close to `from` instead of walking years of slots one at a time.
  let k = Math.max(0, Math.floor(daysBetween(plan.anchor, dayStr(from)) / every) - 1);
  const out = [];
  for (; k * ts.length < max; k++) {
    const day = addDays(plan.anchor, k * every);
    if (plan.end && day > plan.end) break;
    if (toDate(day) > to) break;
    for (let i = 0; i < ts.length && k * ts.length + i < max; i++) {
      const s = make(day, ts[i]);
      if (s.at >= from && s.at <= to) out.push(s);
    }
  }
  return out;
}

/** Hours between doses, used to catch two doses given too close together. */
export function gapHours(plan) {
  if (plan.mode === 'once' || plan.mode === 'asneeded') return 0;
  const ts = times(plan).map((t) => Number(t.slice(0, 2)) + Number(t.slice(3)) / 60);
  if (step(plan) > 1 || ts.length === 1) return step(plan) * 24;
  let g = 24 - ts[ts.length - 1] + ts[0];
  for (let i = 1; i < ts.length; i++) g = Math.min(g, ts[i] - ts[i - 1]);
  return g;
}

/**
 * Where a plan stands. `logs` are its dose records ({slot, at, by, outcome}).
 * Doses logged before the current first-date still count toward the course,
 * so moving the next date never loses history.
 */
export function planState(plan, logs, now = new Date()) {
  const given = logs.filter((l) => l.outcome !== 'skipped' && !l.dup);
  const skipped = logs.filter((l) => l.outcome === 'skipped' && !l.dup);
  const last = given.reduce((a, b) => (!a || b.at > a.at ? b : a), null);
  const base = { given: given.length, skipped: skipped.length, total: Number(plan.total) || null, last };
  if (plan.mode === 'asneeded') return { ...base, open: [], late: [], next: null, complete: !!plan.stopped };
  const before = plan.anchor
    ? given.filter((l) => l.slot && dayStr(slotTime(l.slot)) < plan.anchor).length
    : 0;
  const done = new Set(logs.map((l) => l.slot));
  const every = step(plan);
  const start = plan.anchor ? toDate(plan.anchor) : now;
  // Look back at most 60 days for doses nobody logged.
  const from = new Date(Math.max(start, now - 60 * 864e5));
  const horizon = new Date(Math.max(now, start) + (every + 1) * 864e5);
  let list = slotsBetween(plan, from, horizon, before).filter((s) => !done.has(s.id));
  // Later doses may already be logged; keep looking a little further.
  if (!list.some((s) => s.at > now) && plan.mode !== 'once') {
    const far = new Date(horizon.getTime() + (every * 4 + 2) * 864e5);
    list = slotsBetween(plan, from, far, before).filter((s) => !done.has(s.id));
  }
  if (plan.stopped) list = [];
  const late = list.filter((s) => s.at <= now);
  const next = list.find((s) => s.at > now) || null;
  return { ...base, open: list, late, next, complete: list.length === 0 };
}

const isDay = (s, day) => s.day === day;

/**
 * The shared to-do list. One plan shows as one card even when several doses
 * went unlogged, because catching up on missed doses is a question for the
 * vet and not something to tap through.
 */
export function agenda(plans, logsByPlan, now = new Date(), aheadDays = 7) {
  const today = dayStr(now);
  const until = addDays(today, aheadDays);
  const out = { late: [], today: [], ahead: [] };
  for (const plan of plans) {
    if (plan.stopped || plan.mode === 'asneeded') continue;
    const st = planState(plan, logsByPlan.get(plan.id) || [], now);
    if (st.late.length) {
      const slot = st.late[st.late.length - 1];
      const item = { plan, slot, missed: st.late.length - 1, st };
      // Up to an hour past its time is still simply "due now".
      (now - slot.at > 36e5 || item.missed ? out.late : out.today).push(item);
    }
    for (const slot of st.open) {
      if (slot.at <= now) continue;
      if (isDay(slot, today)) out.today.push({ plan, slot, missed: 0, st });
    }
    const n = st.open.find((s) => s.day > today);
    if (n && n.day <= until && (step(plan) > 1 || plan.mode === 'once')) out.ahead.push({ plan, slot: n, missed: 0, st });
  }
  const by = (a, b) => a.slot.at - b.slot.at || a.plan.name.localeCompare(b.plan.name);
  out.late.sort(by);
  out.today.sort(by);
  out.ahead.sort(by);
  return out;
}

/** Reason to stop and ask before logging a dose, or null. */
export function doseWarning(plan, logs, slot, now = new Date()) {
  const gap = gapHours(plan);
  if (!gap) return null;
  const last = planState(plan, logs, now).last;
  if (!last) return null;
  const hours = (now - new Date(last.at)) / 36e5;
  return hours >= 0 && hours < gap / 2 ? { hours, last, gap } : null;
}

/** Whole days an interval dose was late, so the app can offer to move the next. */
export function daysLate(plan, slot, at = new Date()) {
  return plan.mode === 'interval' && step(plan) > 1 ? Math.max(0, daysBetween(slot.day, dayStr(at))) : 0;
}

export function describe(plan) {
  const t = times(plan);
  if (plan.mode === 'asneeded') return 'As needed';
  if (plan.mode === 'once') return 'Once';
  const n = step(plan);
  const freq = n === 1 ? (t.length === 1 ? 'Every day' : `${t.length} times a day`) : n === 7 ? 'Every week' : `Every ${n} days`;
  return freq;
}
