// One worker per CPU: each has its own event loop and MySQL pool (budget DB_POOL_SIZE x workers against max_connections).
const cluster = require('cluster');
const os = require('os');
const env = require('./config/env');

// On a host that bills for memory the worker count is a cost setting. Left unset it used every CPU the machine reports, and a hosted container
// often reports the whole host (dozens of cores): dozens of ~70 MB workers. It is capped at 3 (about 0.3 GB in all). Set WEB_CONCURRENCY to choose another number.
const DEFAULT_WORKERS = 3;
if (cluster.isPrimary) {
  const n = env.workers || Math.min(os.availableParallelism(), DEFAULT_WORKERS);
  console.log(`Primary ${process.pid} starting ${n} workers`);
  for (let i = 0; i < n; i++) cluster.fork();
  cluster.on('exit', (w, code) => { console.warn(`Worker ${w.process.pid} exited (${code}); restarting`); cluster.fork(); });
} else {
  require('./server');
}
