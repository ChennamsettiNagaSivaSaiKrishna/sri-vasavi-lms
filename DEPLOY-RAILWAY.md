# Deploying on Railway Pro without going over $20 a month

The Pro plan costs $20 a month and includes $20 of usage. This guide sets the app up so that its usage stays well inside that, and so that Railway
itself stops the service rather than bill more. Do step 1 before anything else.

Rates below are the ones in [Railway's pricing docs](https://docs.railway.com/reference/pricing/plans): memory $10 per GB-month, CPU $20 per vCPU-month,
network egress $0.05 per GB, volumes $0.15 per GB-month, all billed by the second for what is actually used. Railway's pricing page and docs have shown
different figures at different times, so check the live page once before you rely on the totals.

## 1. Set a hard limit (this is what guarantees no surprise bill)

Workspace, Usage page, **Set Usage Limits** ([how limits work](https://docs.railway.com/reference/usage-limits), [cost control](https://docs.railway.com/pricing/cost-control)):

- **Email alert: $14.** A warning only; nothing is switched off.
- **Hard limit: $20.** When usage reaches it Railway takes your services offline. The site goes down instead of the bill going up, so treat the alert as the signal to act.

Everything below keeps normal usage far under both numbers.

## 2. One project, two services, one volume. Nothing else.

| Service | What | Notes |
|---|---|---|
| `web` | this repository (the `Dockerfile` and `railway.json` are picked up automatically) | **1 replica** (pinned in `railway.json`). Never turn on more replicas: each is billed in full. |
| `MySQL` | Railway's MySQL template | See the start flags below. |
| Volume on `web` | mounted at `/data` | Uploaded PDFs and proctoring photos. 1 GB is plenty to start; it can be grown later. |

Do **not** add Redis or any other service. The app keeps a small, size-limited cache in each worker and does not need one, and every extra service is
another bill. Do not enable autoscaling.

### MySQL start flags (the biggest saving)

On the MySQL service, Settings, Deploy, Custom Start Command: keep what Railway put there and **append**

```
--innodb-buffer-pool-size=512M --max-connections=120 --performance-schema=OFF
```

`performance-schema=OFF` alone saves a few hundred MB of memory. With these flags the database held at about 700 MB in the load test; with `256M` it
would sit nearer 450 MB, which is enough while the data is under about 500 MB. Raise it only if the database grows.

## 3. Variables for the `web` service

| Variable | Value |
|---|---|
| `NODE_ENV` | `production` |
| `JWT_SECRET` | a long random string (Railway can generate one) |
| `HIDDEN_TABS_PHRASE` | the access code for UI Builder and Certificate Template |
| `CLIENT_ORIGIN` | the service's public URL, `https://<name>.up.railway.app` |
| `DB_HOST` | the MySQL service's **private** address (`${{MySQL.RAILWAY_PRIVATE_DOMAIN}}`), so traffic stays on Railway's private network |
| `DB_PORT` / `DB_USER` / `DB_PASSWORD` / `DB_NAME` | from the MySQL service (`${{MySQL.MYSQLPORT}}` and so on) |
| `STORAGE_DIR` | `/data/storage` |

Leave these at their defaults; they are chosen for the budget, so setting them higher is the only way to make the bill grow:

| Variable | Default | What it limits |
|---|---|---|
| `WEB_CONCURRENCY` | 3 | API workers. About 70 MB each, plus one supervisor. Without the cap the app started one per CPU the host reports, which on a shared host can be dozens. |
| `DB_POOL_SIZE` | 20 | Database connections per worker (3 x 20 = 60 of the 120 allowed). |
| `MEM_CACHE_MB` | 24 | The in-process cache, per worker. It used to grow without a size limit. |
| `STORAGE_MAX_MB` | 3072 | Total size of stored files. New uploads are refused with a clear message at the limit, so uploads cannot grow the volume bill. `0` turns the limit off. |

The database tables and the catalogue index are created on every start (`railway.json` runs the migration first and it is safe to repeat). Load the
college once from your own computer, as in the [Render guide](DEPLOY-RENDER.md): `node server/db/seed.js` (demo data) with the database's public
connection details. Change every demo password straight away.

## 4. What a month should cost

Measured on a laptop, then priced at the rates above. These are estimates, not an invoice.

| Item | Size | About |
|---|---|---|
| API memory | 3 workers + supervisor, about 265 MB idle | $2.70 |
| MySQL memory | about 700 MB with the 512 MB cache (450 MB with 256 MB) | $4.50 to $7.00 |
| CPU, idle | about 0.04 vCPU | $0.80 |
| Volumes | database about 2 GB, files up to 1 GB | $0.45 |
| Network egress | 10 to 20 GB (pages, images, JSON) | $0.50 to $1.00 |
| **Total** | | **about $9 to $12** |

An exam day adds cents: 10,000 students for 15 minutes used four CPUs for about a quarter of an hour (about $0.03), and each worker briefly rose to
about 500 MB (a few cents of memory-seconds). Even a service left at 6 workers for a whole month would add only about $2.

Videos are served by YouTube, so they cost no egress. The home page images are cached by the browser for a year.

## 5. Habits that keep it that way

- Look at the Usage page after the first week and again after the first exam. If the month's projection is over $15, tell me before changing anything.
- For a big exam you may set `WEB_CONCURRENCY=6` for the day and put it back afterwards. Forgetting costs about $2 a month, not more.
- If the site stops after hitting the hard limit, nothing is lost: raise the limit or wait for the next billing period, then redeploy.
- Open exam sign-in 10 to 15 minutes early. Ten thousand sign-ins in the same few seconds queue for a minute or two because password checking is
  deliberately slow; spreading them out avoids it.
- Check `https://<name>.up.railway.app/api/health?db=1` after each deploy. It answers `{"ok":true,"db":true}` when the app and database are both up.
