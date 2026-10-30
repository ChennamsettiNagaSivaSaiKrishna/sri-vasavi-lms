const app = require('./app');
const env = require('./config/env');
const db = require('./config/db');
const { startScheduler } = require('./services/attendanceService');

const server = app.listen(env.port, () => console.log(`Sri Vasavi LMS API listening on :${env.port} (${env.nodeEnv}, pid ${process.pid})`));

startScheduler();
require('./config/revocation').start();

// Keep-alive above typical LB idle timeouts (ALB 60 s) so connections are not reset mid-request.
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

function shutdown() {
  server.close(async () => { await db.pool.end().catch(() => {}); process.exit(0); });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
