const mysql = require('mysql2/promise');
const env = require('./env');

// One pool per process. Connections are reused across requests; `execute` uses server-side prepared
// statements (cached per connection), so hot queries are parsed once and parameters are never interpolated.
const pool = mysql.createPool({
  host: env.db.host,
  port: env.db.port,
  user: env.db.user,
  password: env.db.password,
  database: env.db.database,
  ssl: env.db.ssl,
  waitForConnections: true,
  connectionLimit: env.db.poolSize,
  queueLimit: env.db.queueLimit, // bounded queue: shed load with an error instead of unbounded memory growth
  maxIdle: Math.ceil(env.db.poolSize / 2),
  idleTimeout: 60000,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000,
  charset: 'utf8mb4',
  timezone: 'Z',
  dateStrings: false,
  decimalNumbers: true,
  namedPlaceholders: false,
});

// Every connection runs in UTC so DATE/TIMESTAMP maths is identical across workers and hosts.
// The SQL here was written for MariaDB's default mode. Managed MySQL 8 (Aiven, ...) can start in ANSI mode, where "text" means a column name
// and || means concatenation, and with ONLY_FULL_GROUP_BY: those flags (and the ANSI shorthand that would switch them back on) are taken out so the same queries behave the same everywhere.
const MODE_FIX = "SET time_zone='+00:00', sql_mode = TRIM(BOTH ',' FROM REGEXP_REPLACE(@@sql_mode, ',?(ANSI_QUOTES|PIPES_AS_CONCAT|ONLY_FULL_GROUP_BY|ANSI)(?=,|$)', ''))";
pool.pool.on('connection', (c) => c.query(MODE_FIX));

// rows-only helper around prepared statements
async function query(sql, params = []) {
  const [rows] = await pool.execute(sql, params);
  return rows;
}

async function one(sql, params = []) {
  const rows = await query(sql, params);
  return rows[0] || null;
}

// Runs fn(conn) inside a transaction.
async function tx(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const out = await fn({
      query: async (sql, params = []) => (await conn.execute(sql, params))[0],
      one: async (sql, params = []) => (await conn.execute(sql, params))[0][0] || null,
    });
    await conn.commit();
    return out;
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

module.exports = { pool, query, one, tx };
