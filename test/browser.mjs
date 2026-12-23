// Drives the built app in a real browser against a real server, as two phones.
import { chromium } from 'playwright';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { start } from '../server/server.mjs';
mkdirSync('shots', { recursive: true });
const s = await start({ dataDir: mkdtempSync(join(tmpdir(), 'ui-')), port: 0, www: 'dist', quiet: true });
const br = await chromium.launch({ executablePath: process.env.CHROME || undefined });
const errs = [];
const phone = async (o = {}) => { const c = await br.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1.5, timezoneId: 'America/Puerto_Rico', hasTouch: true, ...o }); const p = await c.newPage(); p.setDefaultTimeout(6000); p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && !/40[134]|Failed to load/.test(m.text()) && errs.push(m.text())); return p; };
const shot = (p, n) => p.waitForTimeout(350).then(() => p.screenshot({ path: `shots/${n}.png` }));
const B = (p, name, exact = true) => p.getByRole('button', { name, exact });
const tab = (p, t) => p.locator('nav.bottom button', { hasText: t });
const join_ = async (p, name, code) => { await p.goto(`http://127.0.0.1:${s.port}/`); await B(p, 'I have a code').click(); await p.getByLabel('Your name').fill(name); await p.getByLabel('Invite or setup code').fill(code); await B(p, 'Connect').click(); await p.getByText('Connected.').waitFor(); };

const a = await phone(), b = await phone({ colorScheme: 'dark' });
await a.goto(`http://127.0.0.1:${s.port}/`); await shot(a, '01-welcome');
await B(a, 'I have a code').click(); await a.getByLabel('Your name').fill('Ana'); await a.getByLabel('Invite or setup code').fill('WRONG'); await B(a, 'Connect').click(); await a.getByText('not right').waitFor(); await B(a, 'Close').click();
await join_(a, 'Ana', s.setup);
await tab(a, 'More').click(); await B(a, 'Add a house').click(); await a.getByLabel('Name').fill("Chris's house"); await a.getByLabel('Most animals').fill('4'); await B(a, 'Save').click();
await B(a, 'Invite someone').click(); const code = await a.locator('.code').innerText(); await shot(a, '02-invite'); await B(a, 'Close').click();
await join_(b, 'Ben', code);
// new rescue
await tab(a, 'Today').click(); await B(a, 'Add a rescue').click(); await B(a, 'Add rescue').click(); await a.getByText('Give them a name').waitFor();
await a.getByLabel('Name', { exact: true }).fill('Coco'); await a.getByLabel('Age, your best guess').fill('8'); await shot(a, '03-new'); await B(a, 'Add rescue').click();
await a.getByText('Kept apart from the other pets').waitFor(); await a.locator('li', { hasText: 'Kept apart from the other pets' }).getByRole('button').click(); await shot(a, '04-arrival');
// a medicine due now
await B(a, 'Care').click(); await B(a, 'Add care').click(); await B(a, 'Deworming').click(); await a.getByLabel('Name of the medicine').fill('Dewormer'); await a.getByLabel('Dose, exactly').fill('1 tablet');
await B(a, 'Every few days or weeks').click(); await a.getByLabel('Days between').fill('14'); await a.getByLabel('How many in total').fill('3'); await a.locator('input[type=time]').fill('00:01'); await shot(a, '05-care'); await B(a, 'Save').click();
await a.getByText('0 of 3').waitFor(); await a.waitForTimeout(900);
// other phone sees it, says I'll do it; both go offline and log the same dose
await b.reload(); await b.getByText('Dewormer').first().waitFor(); await B(b, "I'll do it").click(); await B(b, "You're on it").waitFor(); await b.waitForTimeout(900); await shot(b, '06-today-dark');
await tab(a, 'Today').click(); await a.reload(); await B(a, 'Ben is on it').waitFor();
await a.context().setOffline(true); await b.context().setOffline(true);
await B(a, 'Given').click(); await B(b, 'Given').click(); await a.waitForTimeout(700); await a.getByText(/Offline/).waitFor();
await a.context().setOffline(false); await B(a, 'Offline', false).click(); await a.waitForTimeout(700); await b.context().setOffline(false); await B(b, 'Offline', false).click();
await b.getByText('was logged twice').waitFor(); await shot(b, '07-double');
await B(b, 'It was one dose').click(); await b.waitForTimeout(900); await a.reload(); await a.getByText('Done today').waitFor(); assert.equal(await a.getByText('logged twice').count(), 0);
// course count and next date
await tab(a, 'Animals').click(); await a.getByText('No. 26-001').waitFor(); await a.getByText('1 of 4').waitFor(); await a.locator('.pet').click(); await B(a, 'Care').click(); await a.getByText('1 of 3').first().waitFor();
// health with a photo
await B(a, 'Health').click(); await B(a, 'Add a check').click(); await B(a, 'Ears').click(); await B(a, 'Problem').click(); await a.getByLabel('Weight').fill('27,5'); await a.locator('input[type=file]').setInputFiles('shots/01-welcome.png'); await a.locator('.photos img').waitFor(); await B(a, 'Save').click(); await a.locator('.thumbs img').waitFor(); await a.waitForTimeout(1500);
await b.reload(); await tab(b, 'Animals').click(); await b.locator('.pet').click(); await B(b, 'Health').click(); await b.locator('.thumbs img').waitFor(); await b.getByText('27.5 lb').waitFor();
// vaccine record makes a reminder; adopting removes work from the list
await B(b, 'Records').click(); await B(b, 'Add a record').click(); await B(b, 'Vaccine').click(); await b.getByLabel('Which vaccine').fill('Rabies'); await b.getByLabel('Cost').fill('25'); await b.getByLabel('Booster due').fill('2027-12-23'); await B(b, 'Save').click(); await b.getByText('$25.00').first().waitFor(); await B(b, 'Care').click(); await b.getByText('Rabies booster').waitFor();
await B(b, 'Edit').first().click(); await B(b, 'Adopted').click(); await b.getByLabel('Date', { exact: true }).fill('2026-12-23'); await b.getByLabel('Who they went to').fill('The Riveras'); await B(b, 'Save').click(); await b.waitForTimeout(900); await a.reload(); await a.getByText('Who came home?').waitFor();
await tab(a, 'More').click(); const [dl] = await Promise.all([a.waitForEvent('download'), B(a, 'Export the register').click()]); const csv = (await import('node:fs')).readFileSync(await dl.path(), 'utf8'); console.log(csv); assert.match(csv, /26-001,Coco,Dog/); assert.match(csv, /The Riveras,0,1,25\.00/);
await shot(a, '08-more'); await tab(a, 'Vets').click(); await a.getByLabel('Search vets').fill('aguadilla'); await shot(a, '09-vets');
// demo page, light and dark, narrow phone
for (const [n, o] of [['light', {}], ['dark', { colorScheme: 'dark' }], ['narrow', { viewport: { width: 340, height: 700 } }]]) {
  const d = await phone(o); await d.goto(`file://${process.cwd()}/dist-demo/index.html`); await d.getByText('Ear drops').first().waitFor(); await shot(d, `d-${n}-1today`);
  await d.screenshot({ path: `shots/d-${n}-1full.png`, fullPage: true });
  await tab(d, 'Animals').click(); await shot(d, `d-${n}-2animals`); await d.locator('.pet', { hasText: 'Coco' }).click(); await shot(d, `d-${n}-3arrival`);
  for (const t of ['Care', 'Health', 'Records', 'About']) { await B(d, t).click(); await shot(d, `d-${n}-4${t}`); const w = await d.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert.ok(w <= 0, `${n} ${t} is ${w}px too wide`); }
}
console.log('page errors:', errs); assert.equal(errs.length, 0);
await br.close(); await s.close(); console.log('all good'); process.exit(0);
