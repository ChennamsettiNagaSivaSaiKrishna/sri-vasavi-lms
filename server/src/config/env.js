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
    // connections per worker (budget workers x this against the database's max_connections); each open connection also costs the database memory
    poolSize: num(process.env.DB_POOL_SIZE, 20),
    queueLimit: num(process.env.DB_QUEUE_LIMIT, 2000),
    // Hosted MySQL services (Aiven, TiDB Cloud, ...) require TLS: set DB_SSL=true. The certificate is verified against the system CAs,
    // or against DB_SSL_CA (the provider's CA certificate pasted as text) / DB_SSL_CA_FILE (a path to it). DB_SSL=insecure encrypts without verifying (samples only).
    ssl: (() => {
      const on = (process.env.DB_SSL || '').toLowerCase();
      if (!/^(1|true|yes|insecure)$/.test(on)) return undefined;
      const fromFile = process.env.DB_SSL_CA_FILE ? require('fs').readFileSync(process.env.DB_SSL_CA_FILE, 'utf8') : '';
      const ca = (process.env.DB_SSL_CA || fromFile).replace(/\\n/g, '\n').trim();
      return { minVersion: 'TLSv1.2', rejectUnauthorized: on !== 'insecure', ...(ca ? { ca } : {}) };
    })(),
  },
  // Uploaded PDFs and proctoring photos. On a host that wipes its disk on every deploy, mount a persistent volume here.
  storageDir: process.env.STORAGE_DIR || require('path').join(__dirname, '../../storage'),
  redisUrl: process.env.REDIS_URL || '',
  jwtSecret: process.env.JWT_SECRET || 'dev-only-secret-change-me',
  jwtTtl: process.env.JWT_TTL || '12h',
  // The access code that opens the Admin's two hidden tools (UI Builder, Certificate Template). Set HIDDEN_TABS_PHRASE on the host.
  // The built-in sample code works on a developer's machine only; in production the tools stay locked until the host sets its own.
  toolsPhrase: process.env.HIDDEN_TABS_PHRASE || (process.env.NODE_ENV === 'production' ? '' : 'jujubi'),
  workers: num(process.env.WEB_CONCURRENCY, 0),
};
env.isProd = env.nodeEnv === 'production';

// A short or well-known secret lets anyone who sees one token work out the secret offline and then sign in as any user.
const PLACEHOLDERS = ['dev-only-secret-change-me', 'replace-with-a-long-random-string', 'change-me', 'changeme', 'secret'];
if (env.isProd && (PLACEHOLDERS.includes(env.jwtSecret) || env.jwtSecret.length < 32)) {
  throw new Error('JWT_SECRET must be a long random value (at least 32 characters) in production. Create one with: node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"');
}
if (env.isProd && !env.toolsPhrase) console.warn('HIDDEN_TABS_PHRASE is not set: the Admin hidden tools (UI Builder, Certificate Template) stay locked until it is.');

module.exports = env;
