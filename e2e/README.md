# Browser end-to-end tests

Every record is created **through the screens** (Playwright driving Edge or Chrome), never through SQL or the API:
users of every role, a subject, a course with videos / notes / assignment / PDF, a quiz, a student enrolling and watching.

## One-time setup: a QA stack that never touches your dev data

```bash
# 1. an empty database with only the college, roles, departments and one admin (T-CSE-248 / Srivasavi@123)
cd server
DB_NAME=veda_qa node db/migrate.js
DB_NAME=veda_qa STORAGE_DIR=../.qa_storage node db/seed_clean.js     # NOTE: seed_clean also empties STORAGE_DIR, so always point it at the QA folder

# 2. API on :4100 and the app on :5174, both pointed at that database
PORT=4100 DB_NAME=veda_qa STORAGE_DIR=../.qa_storage CLIENT_ORIGIN=http://localhost:5174 node src/server.js
cd ../client && VITE_API_TARGET=http://localhost:4100 npx vite --port 5174 --strictPort
```

## Run

```bash
cd e2e && npm install
npm test                       # 01 users, 02 subject + course, 03 quiz, 04 student learns, 05 production video
node --test specs/05-production-video.test.js   # needs `npm run build` first; runs the built app with production security headers
```

`npm test` clears `.state.json` first so each run uses fresh IDs. Set `E2E_WEB`, `E2E_API`, `E2E_ADMIN_ID`, `E2E_ADMIN_PW` or `E2E_BROWSER`
to change the defaults. Tests use `reducedMotion: reduce` because the sign-in scene drifts on its own and Playwright waits for elements to be still.

## Responsive audit

`node audit/responsive.js [roles] [sizes]` signs in as every demo role (seed the demo data into a second database, API :4200, app :5175),
opens every screen at phone / tablet / laptop / 2560 px and writes `audit/out/report.json` (overflow, tiny text, small touch targets, console errors)
plus a full-page screenshot per screen.

## Phone scroll performance

`node audit/perf-hero.js [url] [label]` emulates a 393x851 phone at 2.75x with the CPU slowed 4x, scrolls the landing page and prints how many elements get their own
compositor layer, the graphics memory they need, and the share of slow frames. Run it before and after any change to the landing page (needs a production build served on
:5190: `npm run build -w client`, then `npx vite preview --port 5190` from `client/`). Phones that run out of layer memory drop tiles, which shows as blank patches while scrolling.
