// One worker per CPU: each has its own event loop and MySQL pool (budget DB_POOL_SIZE x workers against max_connections).
const cluster = require('cluster');
const os = require('os');
const env = require('./config/env');

if (cluster.isPrimary) {
  const n = env.workers || os.availableParallelism();
  console.log(`Primary ${process.pid} starting ${n} workers`);
  for (let i = 0; i < n; i++) cluster.fork();
  cluster.on('exit', (w, code) => { console.warn(`Worker ${w.process.pid} exited (${code}); restarting`); cluster.fork(); });
} else {
  require('./server');
}
