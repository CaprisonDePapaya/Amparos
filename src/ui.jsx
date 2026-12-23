import { useEffect, useRef, useState } from 'preact/hooks';
import { saveFile, fileUrl, S } from './store.js';
import { all, one } from './store.js';
import { fmtTime, people, fmtDay } from './rules.js';

// ---------- icons (drawn for this app) ----------
const P = {
  paw: 'M12 12.5c-2.6 0-5 2.6-5 4.9 0 1.6 1.2 2.6 2.7 2.6.9 0 1.5-.4 2.3-.4s1.4.4 2.3.4c1.5 0 2.7-1 2.7-2.6 0-2.3-2.4-4.9-5-4.9ZM5.2 9.2a1.8 2.3 0 1 0 .01 0ZM9.4 4.6a1.8 2.5 0 1 0 .01 0ZM14.6 4.6a1.8 2.5 0 1 0 .01 0ZM18.8 9.2a1.8 2.3 0 1 0 .01 0Z',
  list: 'M4 6.5l1.5 1.5L8.5 5M4 13l1.5 1.5 3-3M4 19.5L5.5 21l3-3M12 6.5h8M12 13h8M12 19.5h8',
  cross: 'M9.5 4h5v5.500h5.500v5H14.500v5.500h-5v-5.500H4v-5h5.500Z',
  more: 'M4 7h16M4 12h16M4 17h16', plus: 'M12 5v14M5 12h14', back: 'M15 5l-7 7 7 7', x: 'M6 6l12 12M18 6L6 18', check: 'M5 12.5l4.500 4.500L19 7.500',
  right: 'M9 5l7 7-7 7', cam: 'M4 8h3.500L9 5.500h6L16.500 8H20v11H4ZM12 10a3.300 3.300 0 1 0 .01 0Z', alert: 'M12 4L3 19.500h18ZM12 10v4.500M12 17v.3', share: 'M12 15V4M8 7.500L12 4l4 3.500M5 13v7h14v-7', phone: 'M6 4h4l1.500 4.500L9 10.500c1 2 2.500 3.500 4.500 4.500l2-2.500L20 14v4c0 1-1 2-2 2C10.500 20 4 13.500 4 6c0-1 1-2 2-2Z', pin: 'M12 21s6.500-6.200 6.500-11a6.500 6.500 0 0 0-13 0c0 4.800 6.500 11 6.500 11ZM12 7.800a2.300 2.300 0 1 0 .01 0Z',
};
export const Icon = ({ n, s = 24 }) => <svg class="i" width={s} height={s} viewBox="0 0 24 24" fill={n === 'paw' ? 'currentColor' : 'none'} stroke={n === 'paw' ? 'none' : 'currentColor'} stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={P[n]} /></svg>;

// ---------- toast ----------
let setToastFn = () => {};
export const toast = (text, action) => setToastFn({ text, action, k: Date.now() });
export function Toast() {
  const [t, set] = useState(null);
  setToastFn = set;
  useEffect(() => { if (!t) return; const x = setTimeout(() => set(null), t.action ? 9000 : 4000); return () => clearTimeout(x); }, [t]);
  return <div class="toast" role="status" aria-live="polite">{t && <div key={t.k}><span>{t.text}</span>{t.action && <button onClick={() => { set(null); t.action.go(); }}>{t.action.t}</button>}</div>}</div>;
}

// ---------- pictures ----------
export function Photo({ id, alt = '', class: c = '' }) {
  const [u, set] = useState(null);
  useEffect(() => { let on = true; set(null); if (id) fileUrl(id).then((x) => on && set(x)).catch(() => {}); return () => { on = false; }; }, [id, S.lastSync && !u]);
  return u ? <img src={u} alt={alt} class={c} /> : <span class={`noimg ${c}`}><Icon n="paw" s={28} /></span>;
}
const shrink = async (f) => {
  if (!f.type.startsWith('image/')) return f;
  const b = await createImageBitmap(f, { imageOrientation: 'from-image' });
  const k = Math.min(1, 1600 / Math.max(b.width, b.height));
  const c = document.createElement('canvas');
  c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
  c.getContext('2d').drawImage(b, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob((x) => (x ? ok(x) : no(new Error('photo'))), 'image/jpeg', 0.82));
};
export function Photos({ value = [], onChange, one: single, id }) {
  const [busy, setBusy] = useState(false);
  const pick = async (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    setBusy(true);
    try {
      const ids = [];
      for (const f of files) {
        if (f.type === 'application/pdf' && f.size > 19e6) throw new Error('big');
        ids.push({ id: await saveFile(await shrink(f)), pdf: f.type === 'application/pdf' || undefined });
      }
      onChange(single ? ids.slice(-1) : [...value, ...ids]);
    } catch { toast('That file could not be added. Try a photo, or a PDF under 19 MB.'); }
    setBusy(false);
  };
  return <div class="photos">
    {value.map((p) => <figure key={p.id}>{p.pdf ? <span class="noimg">PDF</span> : <Photo id={p.id} />}<button type="button" aria-label="Remove photo" onClick={() => onChange(value.filter((x) => x !== p))}><Icon n="x" s={16} /></button></figure>)}
    {!(single && value.length) && <label class="addphoto"><Icon n="cam" /><span>{busy ? 'Adding' : single ? 'Add photo' : 'Add photo or PDF'}</span><input id={id} type="file" accept={single ? 'image/*' : 'image/*,application/pdf'} multiple={!single} onChange={pick} /></label>}
  </div>;
}
export function Thumbs({ files = [], open }) {
  return files.length ? <div class="thumbs">{files.map((p) => <button key={p.id} onClick={() => open(p)} aria-label={p.pdf ? 'Open PDF' : 'Open photo'}>{p.pdf ? <span class="noimg">PDF</span> : <Photo id={p.id} />}</button>)}</div> : null;
}

// ---------- sheet ----------
export function Sheet({ title, onClose, children, foot }) {
  const r = useRef();
  useEffect(() => {
    const was = document.activeElement;
    r.current?.focus();
    const k = (e) => e.key === 'Escape' && onClose();
    addEventListener('keydown', k);
    return () => { removeEventListener('keydown', k); was?.focus?.(); };
  }, []);
  return <div class="scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
    <section class="sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={r}>
      <header><h2>{title}</h2><button class="ib" aria-label="Close" onClick={onClose}><Icon n="x" /></button></header>
      <div class="body">{children}</div>
      {foot && <footer>{foot}</footer>}
    </section>
  </div>;
}

export function Pick({ value, options, onChange, none, label }) {
  return <div class="pick" role="group" aria-label={label}>
    {none && <button type="button" aria-pressed={!value} onClick={() => onChange(null)}>{none}</button>}
    {options.map(([k, t]) => <button type="button" key={k} aria-pressed={value === k} onClick={() => onChange(k)}>{t}</button>)}
  </div>;
}

function Times({ value = [], onChange, id }) {
  const v = value.length ? value : ['09:00'];
  return <div class="times">
    {v.map((t, i) => <span key={i}><input id={i ? undefined : id} type="time" aria-label={`Time ${i + 1}`} value={t} onChange={(e) => e.target.value && onChange(v.map((x, j) => (j === i ? e.target.value : x)))} />{v.length > 1 && <button type="button" class="ib" aria-label={`Remove ${fmtTime(t)}`} onClick={() => onChange(v.filter((_, j) => j !== i))}><Icon n="x" s={18} /></button>}</span>)}
    {v.length < 6 && <button type="button" class="link" onClick={() => onChange([...v, v.includes('21:00') ? '15:00' : '21:00'])}>Add a time</button>}
  </div>;
}

/** A form from a list of fields. `fields` may be a function of the current values. */
export function Form({ title, fields, value = {}, save = 'Save', onSave, onClose, onDelete, deleteText = 'Delete' }) {
  const [v, setV] = useState(value);
  const [err, setErr] = useState({});
  const [sure, setSure] = useState(false);
  const list = (typeof fields === 'function' ? fields(v) : fields).filter(Boolean);
  const set = (k, x) => { setV((o) => ({ ...o, [k]: x })); setErr((e) => ({ ...e, [k]: null })); };
  const submit = (e) => {
    e.preventDefault();
    const bad = {};
    for (const f of list) {
      const x = v[f.k];
      if (f.need && (x == null || String(x).trim() === '')) bad[f.k] = f.need;
      else if (f.check) { const m = f.check(x, v); if (m) bad[f.k] = m; }
    }
    setErr(bad);
    const first = list.find((f) => bad[f.k]);
    if (first) return document.getElementById(`f-${first.k}`)?.focus();
    const out = {};
    for (const f of list) if (f.k) { const x = v[f.k]; out[f.k] = typeof x === 'string' ? x.trim() || null : x ?? null; }
    onSave(out);
  };
  const field = (f) => {
    const id = `f-${f.k}`;
    const p = { id, value: v[f.k] ?? '', 'aria-describedby': f.hint ? `${id}-h` : undefined, 'aria-invalid': !!err[f.k] };
    if (f.type === 'area') return <textarea {...p} rows={3} onInput={(e) => set(f.k, e.target.value)} />;
    if (f.type === 'num') return <input {...p} type="text" inputMode="decimal" placeholder={f.ph} onInput={(e) => set(f.k, e.target.value.replace(',', '.').replace(/[^\d.]/g, ''))} />;
    if (f.type === 'date') return <input {...p} type="date" onInput={(e) => set(f.k, e.target.value)} />;
    if (f.type === 'times') return <Times id={id} value={v[f.k]} onChange={(x) => set(f.k, x)} />;
    if (f.type === 'pick') return <Pick label={f.t} value={v[f.k]} options={f.options} none={f.none} onChange={(x) => set(f.k, x)} />;
    if (f.type === 'person') return <Pick label={f.t} value={v[f.k]} options={people().map((m) => [m.id, m.id === S.me.id ? 'Me' : m.name])} none={f.none} onChange={(x) => set(f.k, x)} />;
    if (f.type === 'house') return <Pick label={f.t} value={v[f.k]} options={all('house').map((h) => [h.id, h.name])} none={f.none} onChange={(x) => set(f.k, x)} />;
    if (f.type === 'photos') return <Photos id={id} value={v[f.k] || []} one={f.one} onChange={(x) => set(f.k, x)} />;
    return <input {...p} type={f.type || 'text'} placeholder={f.ph} autocapitalize={f.cap || 'sentences'} autocomplete="off" onInput={(e) => set(f.k, e.target.value)} />;
  };
  return <Sheet title={title} onClose={onClose} foot={<button class="btn" form="form" type="submit">{save}</button>}>
    <form id="form" onSubmit={submit} noValidate>
      {list.map((f) => f.note ? <p class="note" key={f.note}>{f.note}</p> : <div class="field" key={f.k}>
        <label for={`f-${f.k}`}>{f.t}</label>
        {f.hint && <small id={`f-${f.k}-h`}>{f.hint}</small>}
        {field(f)}
        {err[f.k] && <p class="err" role="alert">{err[f.k]}</p>}
      </div>)}
      {onDelete && (sure
        ? <div class="sure"><p>{sure === true ? 'This removes it for everyone.' : sure}</p><button type="button" class="btn red" onClick={onDelete}>{deleteText}</button><button type="button" class="btn line" onClick={() => setSure(false)}>Keep it</button></div>
        : <button type="button" class="link redt" onClick={() => setSure(true)}>{deleteText}</button>)}
    </form>
  </Sheet>;
}

export function Weights({ list }) {
  if (list.length < 2) return null;
  const v = list.map((w) => Number(w.weight));
  const lo = Math.min(...v), hi = Math.max(...v), W = 320, H = 96;
  const t0 = new Date(list[0].at), t1 = new Date(list.at(-1).at);
  const pt = list.map((w, i) => [8 + ((new Date(w.at) - t0) / (t1 - t0 || 1)) * (W - 16), H - 14 - ((v[i] - lo) / (hi - lo || 1)) * (H - 28)]);
  return <figure class="weights"><svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Weight from ${v[0]} to ${v.at(-1)} ${list.at(-1).unit || 'lb'}`}><polyline points={pt.map((p) => p.join()).join(' ')} />{pt.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={i === pt.length - 1 ? 6 : 3.500} />)}</svg><figcaption><span>{fmtDay(list[0].at.slice(0, 10))}: {v[0]}</span><b>{fmtDay(list.at(-1).at.slice(0, 10))}: {v.at(-1)} {list.at(-1).unit || 'lb'}</b></figcaption></figure>;
}
export { one };
