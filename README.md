# Sri Vasavi LMS — full-stack LMS (Sri Vasavi Engineering College, Tadepalligudem)

React client + Express (strict MVC) API + MySQL. Built for 15–20k concurrent students per deployment.

```
client/                 React 18 + Vite. Same design tokens / CSS as the original build (src/styles/styles.css is unchanged)
  src/api/              fetch wrapper (JWT, ApiError)
  src/context/          Auth + UI (toast / modal) providers
  src/components/       Sidebar, VideoPlayer, Icon, Ring, Avatar, FlameBadge
  src/pages/            Landing, Login, Home, Courses, CourseDetail, Achievements, Profile, Tests, Exam, Login
  src/three/landing/    clay models for the builder's 3D widget
server/
  src/config/           env, MySQL pool, cache (Redis or in-process)
  src/routes/           URL -> controller mapping
  src/controllers/      HTTP only: validate input, call a service/model, shape the response
  src/services/         business rules (unit unlock, exam lifecycle, certificates, leaderboard masking)
  src/models/           all SQL (prepared statements only)
  src/middleware/       auth (JWT), rate limits, validation, error handling
  db/schema.sql         tables + indexes     db/seed.js  demo data
  test/api.test.js      integration tests
The browser tests (e2e/), the load-test tools (server/loadtest/), the original prototype (legacy/) and design samples are not needed to build or run the app,
so they are kept outside the project, in a separate folder (see "Archived tools" below).
```

## Run it

Needs Node 20+, MySQL 8, optionally Redis.

```bash
npm install
cp server/.env.example server/.env      # set DB_USER / DB_PASSWORD / JWT_SECRET
npm run db:migrate                      # creates the database and tables
npm run db:seed                         # demo tenant, students, courses, tests, a year of activity
npm run dev:server                      # API on :4000
npm run dev:client                      # React on :5173 (proxies /api to :4000)
```

Demo logins (password `veda@123`): student `VA22CSE1047`, faculty `FAC1001` (faculty sees the question-bank upload on Tests).

Production: `npm run build` then `NODE_ENV=production node server/src/cluster.js` — the API serves `client/dist` with SPA fallback (or serve `dist` from a CDN or nginx **on the same address** and route `/api` to the API, as in `deploy/nginx.conf`: the browser always calls its own site's `/api`, no separate API address is built into the app). Set `JWT_SECRET` (long and random, see Security below), `REDIS_URL`, `DB_*`, `CLIENT_ORIGIN`. Also set `HIDDEN_TABS_PHRASE` (required in production; in development the sample code `jujubi` works): the access code that opens the Admin's two hidden tabs, UI Builder and Certificate Template. The Admin types it into the faint field at the bottom of Personal Information; it lasts until sign-out, and the server refuses both tools without it. `npm test -w server` runs the integration tests against a freshly seeded database.

## REST API (all JSON, Bearer JWT except login)

| Area | Endpoints |
|---|---|
| Auth | `POST /api/auth/login` · `GET /api/auth/me` |
| Courses | `GET /api/courses` · `GET /api/courses/:id` · `GET /api/courses/:id/certificate` |
| Progress | `POST /api/topics/:id/progress` (video sync) · `POST /api/topics/:id/complete` (material) · notes: `GET/POST /api/topics/:id/notes`, `DELETE /api/notes/:id` |
| Achievements | `GET /api/achievements` · `/activity` (heatmap) · `/leaderboard` |
| Profile | `GET/PUT /api/profile` · `PUT /profile/avatar` · `/alerts` · `/anonymous` |
| Roles & users | `POST /api/auth/switch-role` · `GET /api/meta/departments` · `GET/POST /api/users` · `PUT /api/users/:id` · `PATCH /api/users/:id/active` · `POST /api/users/:id/reset-password` · `DELETE /api/users/:id` · `POST /api/users/bulk` · departments (Admin, Principal, Management write; HOD reads) `GET/POST /api/departments` · `PUT/DELETE /api/departments/:id` · course catalogue and enrolment (students) `GET /api/courses/catalog` · `POST /api/courses/:id/enrol` · publish (course owner) `PUT /api/author/courses/:id/publish` · faculty-student assignment (HOD / Principal / Admin) `GET /api/mentoring/faculty` · `GET /api/mentoring/faculty/:id/students` · `POST /api/mentoring/assign` (bulk) · `DELETE /api/mentoring/faculty/:id/students/:studentId` · progress (faculty) `GET /api/mentoring/students` · `GET /api/mentoring/students/:id` · `GET /api/mentoring/courses/:id/scholars` · admin: `GET/PUT /api/admin/settings` |
| Tests | `GET /api/tests` · `GET /api/tests/:id/attempt` · `POST /api/tests/:id/attempts` · `PUT /api/attempts/:id` (autosave) · `POST /api/attempts/:id/violations` · `POST /api/attempts/:id/submit` · faculty: `PUT/DELETE /api/tests/:id/bank` |


## Faculty tooling (Milestone 3)

- **Course Studio** (`/studio`): Course → Units → Topics. Topic types: YouTube link (or https video file), study PDF (uploaded to `STORAGE_DIR/materials`), plain-text notes, assignment brief. Reorder, edit, delete; publish a course so students of any department can enrol in it (unpublishing hides it from the catalogue but keeps current students). YouTube links play through `utils/youtube.js`, which gives the IFrame player the same interface as a `<video>`, so the verified-watch, seek guard, 1.5x cap and blur-pause logic are shared.
- **Quizzes & Exams**: create per course, set duration / submit lock / status, manage questions (Excel upload or one-by-one).
- **Subjects & Faculty** (Admin / Principal / HOD): subjects are created and assigned to a faculty member of the department. Only the assigned faculty can add units, videos, notes, PDFs and quizzes to a subject; faculty cannot create subjects.
- **Automatic attendance** (no manual marking): the student app sends a heartbeat every ~2 min while the tab is visible. A student is present for the day after the admin-set minutes online (default 10, Global Parameters). Attendance % = days present / college days (days with at least one present student) over the last 60 college days; refreshed on presence and every 6 hours.
- **Reports**: quiz results, student active hours (verified video time), period attendance; on-screen preview, then Excel / CSV / PDF (`utils/exporter.js`).
- **Proctoring**: during an exam the HUD sends up to 3 JPEGs per attempt when it sees no face, several faces, an obstructed lens or the student leaves the window. Files go to `STORAGE_DIR/proctor/<attempt>/<n>.jpg`; only the path is in MySQL. Faculty review them at `/proctoring`; Admin (Global Parameters) can download a `.zip` backup (with a manifest CSV) and clear all or old photos.
- **Hosted containers**: the container disk is wiped on each deploy. Mount a persistent volume and set `STORAGE_DIR` to its path so PDFs and photos survive.


## Leadership, messaging and the dashboard builder (Milestones 4 and 5)

- **Dashboards** (Management, Principal, HOD): college-wide (HOD: own departments) students, faculty, logins today, attendance, quiz marks, course progress, a 14-day login chart and a department-wise table (`GET /api/analytics/overview`, cached 60 s). The Users page filters by roll number, role and department, and — only for students — year of study, attendance % and quiz marks %; the filters change with the chosen role. Departments are kept on its second tab; a student belongs to one department and a faculty member or HOD to any number. **There are no sections:** any student can open the Courses screen, browse the published courses of every department and enrol in them. On the third tab an HOD (own departments), Principal or Admin assigns students to faculty by uploading a sheet of `Faculty ID, Student ID` pairs; the faculty member follows those students — and every scholar enrolled in the courses they own — on the **My Students** screen. Deleting a user is permanent (progress, attempts, certificates and sent messages go; subjects they taught become unassigned); Deactivate is the reversible alternative. **Avatars**: every user (all roles) can pick a preset or build a 3D clay character on Personal Information (skin, hair style and colour, mouth, glasses, outfit, background) with a live preview whose head follows the pointer; it is saved as a short code (`3d.1.side.1.smile.none.0.1`, validated by the API) and drawn as a cached still image in the sidebar, leaderboard and profile header, so only the editor holds a WebGL context. Devices without WebGL fall back to the preset drawing.
- **Messages & documents**: Management reaches Principal, HODs, faculty and students; the Principal reaches HODs, faculty and students; an HOD reaches faculty and students of their own departments; a faculty member reaches the students assigned to them and the scholars enrolled in their subjects (groups or individuals). Types: message, memo, directive, circular. Attach PDF / Office / image files (10 MB, content-checked) stored under `STORAGE_DIR/documents`. Audiences are stored as rules (role + department, or individual people), not per-recipient rows, so a message to 35,000 students is one insert. The bell in the header shows unread count.
- **Notice board**: everyone reads; Management, Principal and Admin publish (events, extracurricular, academic, circulars; pin to top).
- **Dashboard Builder** (Admin): drag components (heading, text, metric card, table, chart, dropdown, input, 3D model) onto a canvas per role, reorder, edit, preview, save. Saved layouts replace that role's home screen; "Reset" restores the default. Widgets can only bind to a fixed list of data sources and are validated on the server.

## Demo accounts (created by `npm run db:seed`, password `veda@123` for all)

| Role | ID | Notes |
|---|---|---|
| Student | `VA22CSE1047` | Aarav Krishnan, CSE-B |
| Faculty | `FAC1001` | assigned all four seeded subjects; can message students of CSE-B |
| HOD | `HOD001` | heads CSE and IT |
| HOD + Faculty | `HOD002` | ECE; use the role switcher in the header |
| Principal | `PRIN001` | |
| Management | `MGT001` | |
| Admin | `ADMIN01` | |

Change `DEMO_PASSWORD` in the environment before seeding to use another password, and never run the seed on production data.


## UI Builder (admin)

`/builder` (Admin) controls the whole interface without code:

- **Pages & dashboards** (live WYSIWYG canvas): the canvas renders the real page with real data; there is no separate preview. Hover or click a component to see its outline, its size and a quick-action bar (move, duplicate, wrap in Flexbox / Grid, delete); drag it by its grip to move it, **drag its right edge to resize**. Switch the canvas between Desktop / Tablet / Phone to see how it adapts. Containers nest to any depth (server cap: 12): Card, Columns, Tabs, **Flexbox** (direction, wrap, justify, align, gap) and **Auto-fit grid** (`repeat(auto-fit, minmax(min, 1fr))`). Other components: heading, text, rich text, image, divider, spacer; form inputs; buttons, video, 3D models; live data (metric, table, chart, notices, messages, courses, attendance).
- **Fluid sizing**: widths are never stored in pixels. A resize stores `size: { pref %, min px, max px }` and renders as `width: clamp(min, pref%, max)`; components also adapt to the width of the *container* they sit in (CSS `@container`), so one design works in a sidebar, a column or a phone. Older layouts with 12-column `span` values keep working (they map onto the same formula).
- **Filters & Controls**: Search bar, Dropdown filter, Date range picker and Multi-select tag filter. Each publishes to `filters.<key>` (its *Filter key*); any Metric, Table, Chart, Notice list, Messages list or Course list with the same key in *Filtered by* updates live, on the canvas and on the published page. Departments are matched by code or name; date ranges narrow the login-trend chart. Not built: arbitrary `/api/...?x={{ filters.y }}` queries, because letting layouts call any endpoint would widen what a viewer's browser requests; widgets bind to the data they already know.
- **Extending**: every component is declared with `registerWidget({ type, label, category, icon, acceptsChildren, props, defaults, defaultStyles, render })` in `client/src/pages/builder/model.js`; the palette, property panel and renderer read the registry. The server still validates the saved tree in `server/src/services/widgetSchema.js`, so a brand-new type needs a matching case there.
- **Forms**: put inputs and a Submit button on a page; the server validates each field against the saved design (required, email/phone/URL, ranges, options, dates, file type) and stores the submission. See and export them (Excel/CSV/PDF) under *Form submissions*. Rich-text input and display are sanitised on the server.
- **Navigation**: per role, rename, re-icon, reorder or hide every tab, built-in or custom. Hiding a tab also closes its screen for that role (the data itself stays protected by the API's role rules). Personal Information cannot be hidden.
- **Screen components** (visual editor): pick a role and a built-in screen; each part is a tile you can click to hide, drag to reorder, resize (fluid width) or **replace with widgets** built in the same designer. Saved per role in `ui_block_layout` (run `npm run db:migrate` once) and applied by the real screens through `<Block>`. The tiles are a schematic of each screen, not a live render: the real screens need the target role's data, which an admin session cannot load.
- **Roles**: add a role when a new kind of user appears (library, hostel, accounts…), rename it, delete it when nobody holds it. Assign people to it under Users & Roles (admin only). A new role starts with Home, Messages, Notice Board and Personal Information; its other screens come from builder pages.

## Rules enforced on the server (not just the browser)

- **Verified watch time**: one atomic `INSERT … ON DUPLICATE KEY UPDATE` clamps reported watch time to elapsed real time × 1.6 + 2 s. Completion (≥ 90 % of the faculty duration) is decided by the database, so a tampered client cannot finish a video by claiming progress.
- **Unit locking**: progress writes for unit N+1 are refused (403) until unit N ≥ 90 %; media URLs of locked units are never sent.
- **Exams**: the server clock is the exam clock; the question bank answer key never leaves the API; submit is refused before the faculty threshold; the 3rd violation auto-submits; expired attempts are closed lazily; grading and XP happen server-side; per-student shuffle is seeded and stable across reloads.
- **Leaderboard anonymity**: other students’ anonymous names are masked in the API response.

## Built for 15–20k concurrent students

| Concern | Design |
|---|---|
| Connections | `mysql2` pool per process (`DB_POOL_SIZE`), bounded queue → 503 + `Retry-After` instead of unbounded memory. Budget `pool × workers` against MySQL `max_connections`, or put ProxySQL in front. |
| Queries | Prepared statements only (`pool.execute`). Every hot path is a PK or covering-index lookup: `topic_progress (student_id, topic_id)`, `activity_days (student_id, day)` clustered range scan, leaderboard = backward scan of `student_xp (tenant_id, department_id, xp)` with no filesort, `uq_attempt (test_id, student_id)`. |
| Hot writes | Video sync is one upsert per ~6 s per watcher (≈ 3k writes/s at 20k watchers, all on primary keys). Autosave is debounced client-side (500 ms) and updates one row. |
| Caching | Course catalogue (5 min), topic metadata, question banks (answer key, 10 min), enrolment, leaderboard (30 s) — Redis when `REDIS_URL` is set (shared by all workers) else in-process. Single-flight prevents stampedes. Faculty bank upload invalidates its key. |
| CPU | `node src/cluster.js` forks one worker per core. JWT auth is stateless (no session store). Passwords use scrypt on the libuv pool. Static assets are immutable-cached; responses gzip-compressed. |
| Media | Videos are not served by the API — point `topics.src` at a CDN / object store. |
| Abuse | Per-student rate limits (progress sync, autosave, general); sign-in throttling counts **failed** attempts only (10 per account+address per 5 min, 300 per address per minute; `LOGIN_ACCOUNT_FAILS`, `LOGIN_IP_FAILS`), so a campus NAT can sign thousands of students in; helmet; CORS allow-list; JSON body limit. |
| Sessions | JWT (12 h). Deactivating a user, an admin password reset or a self-service password change ends that user's other sessions within ~5 s (`user_revocations`, re-read by every worker; run `npm run db:migrate` once to create the table). |
| Scale-out | Stateless API → add workers/hosts behind nginx or an ALB. Reads can move to a replica by giving `models/` a second pool; `tenant_id` leads the composite indexes so tenants can later be sharded. |

Measured on one developer laptop (8 logical cores, MariaDB with a 256 MB buffer pool, 4 API processes and the load generator all on the same machine): the realistic request mix sustains about **1,700 requests/s** (≈ 425 per Node process, 0 errors), sign-in about **90 per second** (scrypt, CPU bound), and a 30,000-student session ramp (750k requests) finished with **0 errors** but with multi-second queueing once demand passed capacity. At roughly 0.1 request per active student per second that was about 16,000 simultaneously active students; after slowing video sync to 12 s, the unread poll to 120 s and caching the unread count and course cards it is about 24,000 on the same hardware. See `QA_REPORT.md` for the full numbers and the plan to reach 30,000, and `server/loadtest/` to repeat the test on production-like hardware before launch.

## Public landing page and themes

Logged-out visitors see `client/src/pages/Landing.jsx`: no sidebar, a glass header with a **Login** button, and a full-screen photo hero of the college (the Central Library). The rest of the page uses the app's own components, so it matches the signed-in screens: **clay** stat and department cards (with photo thumbnails in a pressed, neumorphic well), **glass** feature tiles and hero panels, the neumorphic segmented control for the role portals, and the same buttons, chips, shadows and accent colours.

- **Hero (mouse + scroll together)**: the photo is split into depth layers (`client/public/assets/campus/`: sky is generated and replaceable, plus campus, side palms, foreground paving and the overhanging branch, as transparent WebPs). The mouse shifts each layer by a different amount (deep layers); scrolling walks the camera in towards the library door, near layers growing fastest, until it ends on a welcome panel and the page continues. Both are eased every frame and combined (`HeroTour` in `Landing.jsx`). A tiny blurred copy of the photo shows until the sharp layers are decoded.
- **Images**: the source photo was enhanced to 3840x2160 (multi-pass sharpening, artifact smoothing, fine grain) and each layer ships in 1600 / 2560 / 3840 px. The browser picks the size by screen width and pixel density, so phones download about 0.8 MB of layers. A larger original photo would give better results than upscaling; to change the picture, regenerate the layers (sky cut-out by colour, plus the fg / sides / branch masks) and replace the files with the same names.
- **Dark theme** turns the same photo into a night scene (graded down, stars, night sky). The accent colour recolours the buttons, chips and the progress line.
- **Phones**: the hero is full-bleed with a compact panel; the mouse effect is off (no mouse) and the scroll walk-in stays. **Reduced motion**: a still hero, no pinning or floating motes.
- The 3D tilt on cards, fade-in reveals and the closing band's photo parallax stay.

`/login` shares the backdrop and glass styling.

## Differences from the static prototype

- A sign-in screen and a small **Sign out** button in the sidebar footer (needed once data is per-student).
- The faculty question-bank upload is visible to faculty accounts only.
- Everything else (layout, components, tokens, copy, animations) is the original CSS and markup, ported to React.
- The webcam proctoring HUD could not be exercised with a live camera in the automated browser; test it in Chrome.

## Accounts, HOD rules, analytics, topics and quizzes
- **Passwords:** every new account (single or bulk) and every admin / principal / HOD reset gets the default password `Srivasavi@123`; people change it under Personal Information (the seeded demo accounts keep `veda@123`).
- **HOD:** the Users & Roles directory shows only the students and faculty of the HOD's own departments (no admin, principal, management or other HODs); rows they may not change are marked "View only". An HOD can create (single or bulk) students and faculty only — any higher role in a sheet is skipped with a reason. They can post announcements aimed at chosen departments of their own (`notice_departments`; no departments = whole college for the other posting roles), edit or delete only their own, and see them in the Notice Board next to everything addressed to them.
- **Assign students to faculty:** upload `Faculty ID, Student ID` pairs, or type to search — the box suggests students of the HOD's departments by name (any word), roll number or mobile as you type (`GET /api/mentoring/search`).
- **Analytics** (`/analytics`, HOD / Principal / Management / Admin; `GET /api/insights`): filters for department, subject, year of study and activity period drive every chart — donut charts for enrolments by subject (click a slice to focus it), students by department or year, course progress, quiz performance and attendance, daily sign-ins and enrolments, the highest-enrolled subject, subjects assigned, faculty workload, students needing attention and top performers. Six reports download as Excel / CSV / PDF with the same filters (`GET /api/insights/report/:kind`): overview, subjects assigned, course progress, enrolments by subject, faculty workload, students needing attention.
- **Topics hold several items:** a topic is a titled container; its items (video, study PDF, notes, assignment, quiz) are shown together under it. Progress is kept per item (`item_progress`) and a topic is done when all its items are (`topic_progress`, which units, certificates and analytics still read). A quiz item points at one of the faculty's own quizzes; students open it in the proctored exam screen from the topic and return afterwards, and submitting completes the item. `db:migrate` turns every old single-content topic into a topic with one item (same id, progress kept).
- **Video resume:** the player reports its position to the course page after every sync and when it closes, and a collapsed unit closes its open topic (so nothing keeps playing behind the scenes). The position is stored per item on the server (`resume_sec`) and restored on reopening or after a reload.
- **Quiz deadline:** a quiz can have a last date and time (`tests.closes_at`, stored in UTC). After it, students can no longer start the quiz, it reads as closed, and an attempt still running is submitted automatically at that moment.

## Certificates, learning paths, feedback, integrity, first sign-in
- **First sign-in:** an account on the default password (new, bulk-created, or reset) signs in but can do nothing except choose a new password: its token carries a `mcp` claim that `mustChangeGuard` turns into 403 `password_change_required` for every API call except `/auth/me` and `/auth/change-password`; the app shows a "Choose your own password" screen. Accounts created with an explicit password are not flagged.
- **Certificate Template** (Admin tab, `/certificate`): wording (institution, title, lines before a course / a path, closing sentence), up to three signatories, seal text, paper colour, border style, font, colours, watermark and an uploaded logo (PNG / JPEG / WebP up to 200 KB), with a live preview drawn by the same renderer students use. Stored as JSON per tenant (`certificate_templates`); `GET /api/certificate/template`, `PUT / DELETE /api/admin/certificate/template`.
- **Learning paths** (`/paths` for faculty, HOD, Principal, Admin; "Learning paths" tab on a student's Courses screen): a bundle of 1-12 published courses. One click enrols a student in all of them, one progress figure covers the path, and finishing every course issues one path certificate (`certificates.path_id`). `/api/paths` (list, create, update, delete), `POST /api/paths/:id/enrol`, `GET /api/paths/:id/certificate`.
- **Topic feedback:** a student gives a topic 1-5 stars and may say what confused them (`topic_feedback`, anonymous to others). Faculty see each topic's average, spread and comments under My Students -> Topic feedback; HODs and leadership see the lowest-rated topics in Analytics (and as a download). `POST /api/topics/:id/feedback`, `GET /api/mentoring/courses/:id/feedback`, `GET /api/insights/feedback`.
- **Exam integrity report** (Proctoring Review -> Integrity report, `GET /api/proctor/integrity/:testId`): per attempt it lists focus-loss violations, unconfirmed camera, proctoring photos, finishing implausibly fast with a high score, and students who gave the same wrong answers on three or more questions, adds up a risk level (Clear / Low / Medium / High) with the reasons written out, and downloads as Excel / CSV / PDF. It flags attempts for a person to review; it proves nothing by itself.
- **Quiz marking and shuffling:** answers are stored as the original option and marked against the faculty's key, so marking is correct however the options are shown. Each quiz has two switches: shuffle question order (default on) and shuffle answer options (default off, so the A the faculty marked is the A students see).
- **Unit unlocks are remembered** (`unit_unlocks`): a unit a student has opened stays open when the faculty later adds a topic to the unit before it. Percentages are still honest (adding a topic lowers the unit's figure until the student completes it).

## Starting from an empty database
`npm run seed:clean -w server` wipes every table and the uploaded files and leaves only the college, the built-in roles, the 8 departments, the global parameters, the badge catalogue and one account: **T-CSE-248** (Admin + Faculty; CSE, IT) with the default password `Srivasavi@123`, which must be replaced at first sign-in. It refuses to run against a database that is not on this machine. `npm run seed` still loads the demo data used by the automated tests.

## Security
**What the app does for you**
- **The browser is never trusted.** Anyone can open the developer tools and change the page, its scripts, the saved sign-in or any request. So every rule is decided on the server: roles and scopes on every route, exam grading (answers are never sent to the browser), the exam clock, watch time (capped at real elapsed time), attendance and XP. Changing the page changes only what that one person sees.
- **Nothing secret reaches the browser.** The built app contains no keys, passwords or server addresses: it talks to its own `/api` on the same address, has no source maps and no console output. Secrets live only in the host's environment variables.
- **Sign-in.** Passwords are stored as salted scrypt hashes. Tokens use HS256 only (other algorithms, `none` and tampered tokens are refused), last 12 hours and end at once when the password changes or the account is deactivated. Failed sign-ins are throttled per account + address and per address (with several workers each worker counts its own).
- **Headers (production).** A strict content policy: only this site and YouTube may run scripts or be framed, no inline scripts, no plugins; the spreadsheet and PDF libraries are bundled, so no public script host is trusted. HSTS for a year, `nosniff`, no framing, only the camera is allowed (proctoring), and API answers are `no-store`.
- **Uploads** are accepted by what they contain (PDF / image signatures), stored under the extension that matches, size-limited, and sent back as downloads or sandboxed with their real type. A page called `.pdf` or `.html` can never be served as a web page.
- **Text** from users is shown as text; rich text and form fields pass through an allow-list sanitiser; buttons and images may link only to a page of this site or an https address.
- **Errors** say what a person needs to know, never stack traces, SQL or server details.

**What the person running it must do**
1. Set `JWT_SECRET` to a long random value (at least 32 characters; production refuses to start otherwise): `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`.
2. Set `HIDDEN_TABS_PHRASE` to your own access code (without it the two hidden Admin tools stay locked in production).
3. Change the demo passwords, and tell new users to replace their first password at once (the app forces it).
4. Keep `server/.env` out of Git (it is in `.gitignore`); give the database user only the rights it needs; use TLS to the database (`DB_SSL=true`).
5. Run `npm audit --omit=dev` now and then and update. Today the only finding is a moderate one in `archiver` (a download-as-zip helper; its glob feature, the part the advisory is about, is never used).

## Archived tools

These are not needed to build, deploy or run the app, so they live in a separate folder next to the project (`lms_claude_extras`), with the same
folder layout, instead of inside it:

| Folder | What it is | Size |
|---|---|---|
| `e2e/` | Playwright browser tests that create every record through the screens, and a responsive audit | 14 MB (13 MB is its `node_modules`) |
| `server/loadtest/` | the load-test kit (10,000-student quiz and video tests, Telusko course loader) and its results | 3.6 MB |
| `legacy/` | the original no-build prototype | 0.2 MB |
| `client/public/_proto/` | design samples for the loaders, 404 pages and phone home page | 0.1 MB |
| `client/public/assets/campus/photo-3840.webp` | a 4K photo nothing references | 1.3 MB |

To use one again, copy it back to the same path in the project (for example `e2e/` to `e2e/`, then `npm install` inside it). The load tests need a throw-away
database, never real data; their README explains how.
