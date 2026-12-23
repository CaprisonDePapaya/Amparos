# Amparo

One shared care list for a small animal rescue spread over several houses.
Created by Christian, Erika and Chris.

## What it does

- **Today**: everything due in every house. Say "I'll do it", mark it given, undo it. Late items stand out.
- **Animals**: number, photo, story, house, status, microchip, "needs a home by" date, and how full each house is.
- **Arrival**: 17 steps for a new rescue, based on topics in ASPCApro's shelter intake training.
- **Care**: medicines, deworming, flea, eye, ear and skin care, vaccines, vet visits and chores. Counts doses ("2 of 3") and records who gave each one and when.
- **Health and records**: checks with photos, weight chart, vet visits, vaccines, receipts and cost per animal.
- **Vets** in Puerto Rico, from OpenStreetMap (ODbL).
- **Register export** (CSV) for a rescue application.
- **In-app updates** from this repository's GitHub Releases. No token or GitHub account needed.

## Double-dose protection

- Marking a dose soon after the last one asks first.
- If two phones log the same dose while offline, both logs are kept and everyone sees a red warning.
- Late reminders say to open the app and look, because someone may have done it while that phone was asleep.

## Parts

| Folder | What |
| --- | --- |
| `src/` | The app (Preact). `engine.js` has all schedule rules, `store.js` the offline storage and syncing |
| `server/` | The sync server for the ZimaBoard: one file, no packages, SQLite. See `server/README.txt` |
| `android/` | Android wrapper (Capacitor) and the update installer |

## Release

1. Add the secret described at the top of `.github/workflows/android.yml`.
2. Push a branch named `release/0.1.0`, or run the workflow by hand with a version.
3. Install the APK from the release page once. After that, use **More > App updates**.

## Development

```sh
npm install
npm test                        # schedule and sync tests
npx vite build                  # screens, into dist/
WWW_DIR=dist DATA_DIR=data node server/server.mjs
node test/browser.mjs           # two phones in a real browser (needs Chrome)
```
