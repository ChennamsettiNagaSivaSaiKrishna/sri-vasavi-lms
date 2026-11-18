const app = require('./app');
const env = require('./config/env');
const db = require('./config/db');
const { startScheduler } = require('./services/attendanceService');

// The waiting line for connections the workers have not accepted yet. Node's default (511) overflows when thousands of people press Sign in in the same
// seconds, because every worker is busy hashing passwords: the overflow is refused outright (ECONNREFUSED) instead of waiting its turn. The operating
// system may cap this lower; it costs no memory to ask.
const server = app.listen({ port: env.port, backlog: Number(process.env.LISTEN_BACKLOG) || 4096 }, () => console.log(`Sri Vasavi LMS API listening on :${env.port} (${env.nodeEnv}, pid ${process.pid})`));

startScheduler();
require('./services/badgeEngine').startBackfill(); // students who already qualify get their badge levels quietly, once
require('./config/revocation').start();
require('./services/proctorService').startPurge(); // proctoring photos older than the admin's keep-for-N-days setting are deleted

// Keep-alive above typical LB idle timeouts (ALB 60 s) so connections are not reset mid-request.
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

function shutdown() {
  server.close(async () => { await db.pool.end().catch(() => {}); process.exit(0); });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
