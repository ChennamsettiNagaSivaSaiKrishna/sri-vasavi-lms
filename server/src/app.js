const path = require('path');
const fs = require('fs');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const compression = require('compression');
const env = require('./config/env');
const routes = require('./routes');
const { notFound, errorHandler } = require('./middleware/error');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1); // behind nginx / a load balancer: req.ip is the real client

app.use(helmet({
  contentSecurityPolicy: env.isProd ? {
    useDefaults: true,
    directives: {
      'default-src': ["'self'"],
      // YouTube lessons: the IFrame API script, its iframe, and (below) a referrer, which YouTube requires before it will play an embed
      'script-src': ["'self'", 'https://cdn.jsdelivr.net', 'https://www.youtube.com', 'https://s.ytimg.com'],
      'frame-src': ['https://www.youtube-nocookie.com', 'https://www.youtube.com'],
      'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      'font-src': ["'self'", 'https://fonts.gstatic.com'],
      'img-src': ["'self'", 'data:', 'blob:'],
      'media-src': ["'self'", 'blob:', 'https:'],
      'connect-src': ["'self'", 'https://cdn.jsdelivr.net'],
      'worker-src': ["'self'", 'blob:'],
    },
  } : false,
  crossOriginEmbedderPolicy: false,
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' }, // helmet's default (no-referrer) makes YouTube refuse embeds (error 153)
}));
app.use(cors({ origin: env.clientOrigin.split(','), credentials: false, maxAge: 86400 }));
app.use(compression());
app.use(express.json({ limit: '1mb' }));

app.use('/api', routes);
app.use('/api', notFound);

// Production: the same process (or CDN origin) serves the built React app with SPA fallback.
const dist = path.resolve(__dirname, '../../client/dist');
if (fs.existsSync(dist)) {
  app.use('/assets', express.static(path.join(dist, 'assets'), { immutable: true, maxAge: '1y' }));
  app.use(express.static(dist, { maxAge: '5m' }));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.use(errorHandler);

module.exports = app;
