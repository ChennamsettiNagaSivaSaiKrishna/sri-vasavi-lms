# Load testing

Never run against production data: `seed_load.js` adds 30,000 students (`LD000001`..`LD030000`, password `veda@123`).

```bash
npm run migrate -w server && npm run seed -w server          # fresh base data
node server/loadtest/seed_load.js 30000                       # add the load students (~3 s)
PORT=4010 node server/src/server.js &                         # or: WEB_CONCURRENCY=4 node server/src/cluster.js

# 1) sign-in throughput (scrypt is CPU bound)
node server/loadtest/loadgen.js login --n 1200 --conc 96 --port 4010
# 2) saturation: closed loop, finds the maximum requests/s of the realistic request mix
node server/loadtest/loadgen.js sat --conc 200 --secs 30 --port 4010            # several ports: --ports 4011,4012,4013,4014
# 3) mixed behaviour of N students (unread poll 60 s, presence 120 s, a page every 60 s, 30 % watching video every 6 s)
node server/loadtest/loadgen.js mixed --users 30000 --ramp 90 --hold 120 --port 4010
```

Tokens are signed with `JWT_SECRET` so the run measures the API, not sign-in; each virtual user sends a distinct `X-Forwarded-For`
(the server trusts one proxy hop). Re-run `npm run seed -w server` afterwards to remove the load students.

## Whole-campus test (`campus.js`)

Real HTTP flow for 10,000 students + 3,000 faculty: simultaneous sign-in, 500 subjects with videos and a 10-question quiz each
(built through the authoring API), enrolment, 5,000 students playing a video, then 10,000 quizzes at once while 5,000 more play a video.
Quiz scores are checked against the answers the virtual students gave. Use a throw-away database and a separate MariaDB instance:

```bash
DB_PORT=3307 DB_PASSWORD= DB_NAME=veda_loadtest node server/db/migrate.js && DB_PORT=3307 DB_PASSWORD= DB_NAME=veda_loadtest node server/db/seed_clean.js
NODE_ENV=production PORT=4010 WEB_CONCURRENCY=4 DB_PORT=3307 DB_PASSWORD= DB_NAME=veda_loadtest node server/src/cluster.js &
node server/loadtest/campus.js --phase seed,login,build,enrol,watch,peak,verify --dbport 3307 --state /tmp/campus-state.json
```
Results are written to `loadtest/results/`. `seed_clean.js` wipes the database it points at (and STORAGE_DIR files): set `STORAGE_DIR` to a scratch folder.

Overload behaviour (set on the API, per worker): `LOGIN_MAX_INFLIGHT` (default 120) bounds sign-ins held at once; beyond it the API answers `503` + `Retry-After`
and the sign-in page retries by itself with growing pauses (about 4 min in all). The client also repeats a GET twice on `503`. A `503` never counts as a failed sign-in for the rate limiters.
`campus.js` repeats sign-ins and reads the same way, and reports `readsFailedForStudent` (what a student would finally have seen).

## Statistics page

`node server/db/seed_stats_page.js` installs (or refreshes) the "College statistics" page - pie / donut charts, summary cards, bar charts, tables, filters, tabs and a request-a-report wizard - for Admin, Principal, Management and HOD. It is built from UI Builder components, so it opens and edits under UI Builder > Pages & dashboards. Safe to run again (it replaces the page with the same address).
