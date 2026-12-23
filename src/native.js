// The few things a web page cannot do alone: phone reminders, sharing,
// the back button and installing updates.
import { Capacitor, registerPlugin, SystemBars, SystemBarsStyle, SystemBarType } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Share } from '@capacitor/share';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { App } from '@capacitor/app';
import { S, all, one } from './store.js';
import { agendaSlots } from './rules.js';

export const isApp = Capacitor.isNativePlatform();
export const Updater = registerPlugin('Updater');

// The top of every screen is yellow, so the clock and battery stay dark.
if (isApp) SystemBars.setStyle({ style: SystemBarsStyle.Light, bar: SystemBarType.StatusBar }).catch(() => {});

export function onBack(fn) { if (isApp) App.addListener('backButton', () => { if (!fn()) App.minimizeApp(); }); }
export function onResume(fn) { if (isApp) App.addListener('resume', fn); }

export async function shareText(title, text) {
  if (isApp) return void (await Share.share({ title, text }).catch(() => {}));
  if (navigator.share) try { return void (await navigator.share({ title, text })); } catch (e) { if (e.name === 'AbortError') return; }
  await navigator.clipboard.writeText(text);
  return 'Copied. Paste it wherever you need it.';
}
export async function shareFile(name, text, type) {
  if (isApp) {
    const f = await Filesystem.writeFile({ path: name, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
    return void (await Share.share({ title: name, files: [f.uri] }).catch(() => {}));
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
}

const num = (s) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h) % 2147483646 + 1; };
/** What this phone should remind about over the next few days. */
export function reminders(now = new Date()) {
  const { remind, overdue, houses } = S.prefs;
  const out = [];
  for (const { plan, slot } of agendaSlots(all('plan'), now, 5)) {
    const a = plan.animal && one(plan.animal);
    const house = a?.house || plan.house;
    if (houses.length && house && !houses.includes(house)) continue;
    const who = a ? `${a.name}: ` : '';
    const mine = !plan.who || plan.who === S.me?.id;
    if (remind && mine && slot.at > now) out.push({ id: num(slot.id), title: `${who}${plan.name}`, body: [plan.dose, plan.how].filter(Boolean).join(' · ') || 'Due now', at: slot.at });
    const late = new Date(slot.at.getTime() + 36e5);
    // Someone may have given it while this phone was asleep, so the wording
    // never tells anyone to just go ahead and give a dose.
    if (overdue && late > now) out.push({ id: num(`late${slot.id}`), title: `${who}${plan.name} may be late`, body: 'Open Amparo to see if someone already did it.', at: late });
  }
  return out.sort((x, y) => x.at - y.at).slice(0, 60);
}
let t;
export function scheduleReminders() {
  if (!isApp) return;
  clearTimeout(t);
  t = setTimeout(async () => {
    try {
      const old = await LocalNotifications.getPending();
      if (old.notifications.length) await LocalNotifications.cancel({ notifications: old.notifications.map(({ id }) => ({ id })) });
      const list = reminders();
      if (!list.length || (await LocalNotifications.checkPermissions()).display !== 'granted') return;
      await LocalNotifications.schedule({ notifications: list.map(({ at, ...n }) => ({ ...n, schedule: { at, allowWhileIdle: true } })) });
    } catch (e) { console.warn('reminders', e); }
  }, 1500);
}
export const askReminders = async () => !isApp || (await LocalNotifications.requestPermissions()).display === 'granted';
