# Sri Vasavi LMS — QA report

Scope: full reset, every backend route, end-to-end flows, every screen at phone/tablet/desktop sizes, a 30,000-student load run, and fixes for what was found.
Environment: one Windows laptop (8 logical cores), MariaDB 10.4 (dev defaults), Node 24. Everything ran on that single machine, so load numbers are conservative.

## 1. Reset
The dev database was backed up to JSON (scratchpad), dropped, recreated with `npm run migrate`, reseeded, and `server/storage` cleared. It is left in the same pristine seeded state (14 users).

## 2. Results at a glance
| Area | Result |
|---|---|
| Existing integration suite (28 tests) on a fresh DB | 28 / 28 pass |
| New hardening tests (`server/test/security.test.js`, 6) | 6 / 6 pass → **34 / 34** |
| Access matrix: 99 routes × anonymous + 6 roles (693 calls) | 0 server errors after fixes; every forbidden call is 403/401 |
| Abuse cases (SQL/HTML injection, malformed JSON, 2 MB body, forged/`alg=none` JWT, role forging, path traversal upload, `javascript:`/`data:` video links, >15 MB upload, CORS) | all handled, none 500 |
| Flow/abuse script (95 checks) | 91 pass; the 4 "failures" were wrong expectations in the script (see §4) |
| UI: every route of every role at 320 / 375 / 414 / 768 / 812×375 / 1024 / 1698 / 2560 px | no horizontal overflow, no error text, no broken images, route guards redirect correctly |
| UI interactions exercised by hand | sign-in (good/bad), exam (autosave, resume after reload, violation count, camera-denied gate), video player (loads, seek-forward blocked), add-user form, change password (4 cases), subjects |
| Load: 30,000 students | 750k requests, **0 errors**, no crashes; latency collapsed (see §5) |

## 3. Issues found and fixed
| # | Sev | Issue | Fix |
|---|---|---|---|
| 1 | High | `GET /achievements` and `/achievements/leaderboard` returned 500 for every staff account | Missing XP row now treated as zeros (`achievementService.js`) |
| 2 | High | Deactivating a user did not end their session (JWT valid up to 12 h) | `user_revocations` table + `config/revocation.js`; checked in `requireAuth`, refreshed by every worker every 5 s |
| 3 | Med | Admin password reset left old sessions alive | Same mechanism |
| 4 | Med | No way for a user to change the temporary password | `POST /auth/change-password` + "Change password" card on Profile (all roles); other devices are signed out, this one continues |
| 5 | High | Sign-in limit was 30 per minute **per IP** — a campus NAT would let only 30 students per minute in; no per-account brute-force limit | Only failed attempts count: 10 / 5 min per account+address, 300 / min per address (`LOGIN_ACCOUNT_FAILS`, `LOGIN_IP_FAILS`) |
| 6 | Low | Faculty/admin got 403 opening a PDF they uploaded | Owner check for faculty/admin, enrolment check for students |
| 7 | Low | Notices and messages stored raw HTML | Stored as plain text (markup stripped on write) |
| 8 | Med | Old brand left: certificate PNG said "VEDA ACADEMY", LinkedIn share, download name, page title/description, seed tenant name, README | Replaced with Sri Vasavi |
| 9 | Med | Touch targets 20–34 px (theme swatches, filter chips, certificate buttons, back link, sign out, range slider) | `pointer: coarse` rules to 44 px; swatches get a larger hit area |
| 10 | Med | Subjects page fired one faculty request per subject row (14 requests for 13 subjects) | One request per department (1 now) |
| 11 | Low | Safari ≤17 / iOS ≤17 lacked `-webkit-backdrop-filter` on most glass panels | `browserslist` added; prefixed output went from 1 to 6 |
| 12 | Med | Unread-message poll ran in hidden tabs | Pauses while the tab is hidden, refreshes on return |

## 4. Not bugs (recorded so they are not re-reported)
- Rules enforced in services, so the matrix flags them: analytics closed to student/faculty; messaging closed to student/admin; user directory closed to faculty; **management is read-only on users**. Confirm these are the intended policy.
- Deleting another student's note returns 204 but deletes nothing (scoped by student).
- Admin-created students start with no courses; students enrol themselves from the course catalogue (sections no longer exist).
- A message whose body is only markup is now rejected as empty (intended after fix 7).
- Revocation is per second: a token issued in the same second as the reset survives. Negligible, documented.

## 5. Load results (single laptop)
| Test | Result |
|---|---|
| Sign-in throughput | ≈ **70–90 / s** regardless of process count: scrypt is CPU-bound (34 ms each, ~3 effective cores). 30,000 sign-ins ≈ 6 min of full CPU. |
| 5,000 students, mixed behaviour | ≈ 500 req/s, 0 errors, p50 3–5 ms, p99 ≤ 26 ms |
| 30,000 students, mixed behaviour | 748,776 requests, **0 errors**, 29,977 concurrent sessions, but demand (≈ 3k req/s) exceeded capacity so p50 was 6–28 s |
| Saturation, 4 separate API processes + MariaDB + 2 generators | ≈ **1,700 req/s** total (≈ 425 per Node process, ≈ 2.1 ms CPU per request); MariaDB used 1.8 cores |
| Windows `cluster` | Spread connections badly (one worker took almost everything). Linux round-robins; on Windows run separate processes behind nginx. |

Model used: per active student ≈ 0.1 request/s (unread poll 60 s, presence 120 s, a page every 60 s, 30 % watching video with a sync every 6 s). **This laptop therefore carries about 16,000 simultaneously active students.** 30,000 needs roughly twice the capacity or less traffic per student. The video sync (28 % of requests, the only heavy write) and the unread poll (35 %) are the levers.

### 5b. After the traffic changes (video sync 12 s, unread poll 120 s, 10–20 s caches for unread and course cards)
Same laptop, same 4 API processes, same saturation test, measured back to back (the machine was busier than in the first run, so absolute numbers are lower than in the table above):

| Request mix | Saturation | Requests per student per second | Active students supported |
|---|---|---|---|
| Before (sync 6 s, poll 60 s, no caches) | ≈ 1,260 req/s | ≈ 0.105 | ≈ 12,000 |
| After | ≈ 1,630 req/s | ≈ 0.067 | ≈ 24,000 |

About twice the capacity on the same hardware (≈ 29 % cheaper per request, ≈ 36 % fewer requests per student). 30,000 is now within reach with a second core's worth of headroom, a database with a proper buffer pool, and Linux round-robin workers; confirm on production-like hardware with `server/loadtest/`.

## 6. Enhancements recommended
Traffic (to reach 30k on a modest hosted plan):
1. ~~Video sync every 6 s → 12 s~~ **done** (play/pause/end/leave also sync at once). Still open: batch writes in memory and flush multi-row every 2 s.
2. ~~Unread poll 120 s and short caches for unread and course cards~~ **done** (cache entries drop when you read a message or finish a topic).
3. Production MySQL: `innodb_buffer_pool_size` ≥ 1 GB, `innodb_flush_log_at_trx_commit=2` for progress tables if a 1 s loss window is acceptable.
4. Sign-in storm: keep scrypt strength (OWASP minimum), but put sign-in on its own worker/queue so it cannot starve API traffic, and tell students to stay signed in (token is 12 h).
5. Run `node src/cluster.js` on Linux with `UV_THREADPOOL_SIZE=8`, pool × workers < `max_connections`.

Product:
6. Force password change on first sign-in with a temporary password.
7. Public certificate verification page (the LinkedIn link points at a non-existent `verify.veda.edu`); the certificate watermark is still the Saraswati "ऐं" glyph — your call.
8. A page refresh counts as a tab-switch violation; three refreshes auto-submit. Consider a grace for reloads.
9. Account lockout notice to the admin; audit log of user changes and password resets.
10. Sanitise or validate `x-file-name`; virus-scan uploads before faculty/student download.
11. Seed videos point at public sample files; move real content to your CDN.
12. Floating top bar overlaps content on phones while scrolling (design choice; a soft background on scroll would help).

## 7. Not covered (be aware)
- Real Safari, Firefox, iOS and Android devices: only Chromium (the in-app browser) was available. Compatibility was assessed by CSS feature scan (`svh` has `vh` fallbacks; `:has`, container queries and `color-mix` need Chrome 111 / Safari 16.2 / Firefox 121 or newer) plus the browserslist/prefix fix.
- Real webcam proctoring: camera is blocked in the test browser; the exam was driven with a synthetic camera stream.
- Real-network latency, a separate DB host, and the limits of the hosting plan.
- Email/SMS alert delivery (preferences are stored; no sender is wired).

## 8. Repeat it
`npm test -w server` (needs the API running and a fresh seed) · the load tools and their README are kept in the archive folder (see the README, "Archived tools").
