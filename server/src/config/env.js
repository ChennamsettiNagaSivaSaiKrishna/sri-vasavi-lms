require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });

const num = (v, d) => (v === undefined || v === '' ? d : Number(v));

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: num(process.env.PORT, 4000),
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: num(process.env.DB_PORT, 3306),
    user: process.env.DB_USER || 'veda',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'veda_academy',
    poolSize: num(process.env.DB_POOL_SIZE, 40),
    queueLimit: num(process.env.DB_QUEUE_LIMIT, 2000),
    // Hosted MySQL services (TiDB Cloud, Aiven, ...) require TLS: set DB_SSL=true. Certificates are verified against the system CAs.
    ssl: /^(1|true|yes)$/i.test(process.env.DB_SSL || '') ? { minVersion: 'TLSv1.2', rejectUnauthorized: true } : undefined,
  },
  // Uploaded PDFs and proctoring photos. On Railway mount a Volume here (container disk is wiped on every deploy).
  storageDir: process.env.STORAGE_DIR || require('path').join(__dirname, '../../storage'),
  redisUrl: process.env.REDIS_URL || '',
  jwtSecret: process.env.JWT_SECRET || 'dev-only-secret-change-me',
  jwtTtl: process.env.JWT_TTL || '12h',
  // The access code that opens the Admin's two hidden tools (UI Builder, Certificate Template). Set HIDDEN_TABS_PHRASE on the host to change it.
  toolsPhrase: process.env.HIDDEN_TABS_PHRASE || 'jujubi',
  workers: num(process.env.WEB_CONCURRENCY, 0),
};
env.isProd = env.nodeEnv === 'production';

if (env.isProd && env.jwtSecret === 'dev-only-secret-change-me') {
  throw new Error('JWT_SECRET must be set in production');
}

module.exports = env;
