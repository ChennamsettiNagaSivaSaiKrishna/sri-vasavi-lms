# Sample deployment on Render (free)

For trying the LMS online with a few testers, not for real use or load. Free limits: the service sleeps after 15 minutes idle (the first visit then takes about a minute), uploads are wiped on redeploy, and the CPU is small, so sign-ins are slow.

Render has no free MySQL/MariaDB, so the database is a free external one (below) and Render only runs the web service.

## 1. Free MySQL-compatible database
Create one at [TiDB Cloud Serverless](https://tidbcloud.com) (or Aiven free MySQL). Note its host, port, user, password and database name. Both require TLS, which the app handles with `DB_SSL=true`.

## 2. Create the tables and demo data (from your laptop, once)
PowerShell, from `F:\lms_claude\server`, with the database's real values:

```powershell
$env:DB_HOST="<host>"; $env:DB_PORT="<port>"; $env:DB_USER="<user>"; $env:DB_PASSWORD="<password>"; $env:DB_NAME="<database>"; $env:DB_SSL="true"
node db/migrate.js
node db/seed.js
```

`seed.js` loads the demo college (admin `ADMIN01` / `veda@123`, plus students, faculty, courses). Use `node db/seed_clean.js` instead for an empty college.

## 3. Put the code on GitHub
The folder is not a Git repository yet. Create a **private** GitHub repo and push `F:\lms_claude` (`.gitignore` already excludes `.env` and `node_modules`).

## 4. Create the Render service
Render dashboard → **New → Blueprint** → pick the repo. It reads `render.yaml` (Docker, free plan). Fill in the prompts:

| Variable | Value |
|---|---|
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | from step 1 |
| `HIDDEN_TABS_PHRASE` | an access code of your own, for the Admin's UI Builder and Certificate Template. **Required**: without it those two tools stay locked (the old built-in sample code no longer works on a hosted site) |
| `CLIENT_ORIGIN` | `https://<your-service>.onrender.com` (edit after the first deploy shows the URL) |

`JWT_SECRET` is generated for you (a long random value; the app refuses to start in production with a short or sample one). After the first deploy, open `https://<your-service>.onrender.com/api/health`: it should answer ok. Then sign in at the root URL.

## Notes
- Change the demo passwords (`veda@123`) before sharing the link widely, and never put a real password, key or token in a file that goes to GitHub. The README has a "Security" section with the full checklist.
- To move to a real deployment later: paid web instance, a paid database, and a persistent disk mounted at `STORAGE_DIR`.


## If the site shows "Service waking up" for a long time

Render's free plan puts the service to sleep after 15 minutes without a visit; the next visit shows that page for about a minute while the app starts. That is normal.
If it never finishes:

1. **The database is asleep.** The free Aiven MySQL powers itself off when idle. Open the Aiven console and power it on, then reload the site. `/api/health?db=1` tells you: it answers `{"ok":true,"db":true}` only when the database is reachable (plain `/api/health` only says the app itself is up).
2. **Check the Render logs** (service -> Logs). The health page itself no longer says why the database failed (that would help an attacker); the reason is printed in the log as `[health] database check failed: ...`. `Access denied` means `DB_PASSWORD` is wrong; `ECONNREFUSED` / `ETIMEDOUT` means the database is off or the host/port is wrong.
3. **Keep it awake** (optional): a free monitor such as UptimeRobot calling `https://<your-service>.onrender.com/api/health?db=1` every 5-10 minutes keeps both the service and the database from sleeping.
