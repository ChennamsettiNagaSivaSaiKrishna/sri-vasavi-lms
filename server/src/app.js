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
      // YouTube lessons: the IFrame API script, its iframe, and (below) a referrer, which YouTube requires before it will play an embed.
      // Every other script (spreadsheet and PDF export included) ships inside the app itself, so no public CDN is trusted to run code here.
      'script-src': ["'self'", "'wasm-unsafe-eval'", 'https://www.youtube.com', 'https://s.ytimg.com'], // wasm-unsafe-eval: only lets the on-device face model (WebAssembly shipped with the app) compile; it does not allow eval() of text
      'frame-src': ['https://www.youtube-nocookie.com', 'https://www.youtube.com'],
      'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      'font-src': ["'self'", 'https://fonts.gstatic.com'],
      'img-src': ["'self'", 'data:', 'blob:'],
      'media-src': ["'self'", 'blob:', 'https:'],
      // The exam page's camera checks fetch their WebAssembly runtime and models from free public copies first (jsDelivr's npm mirror, Google's MediaPipe model bucket),
      // each pinned to an exact file and checked against a hash, so Railway does not pay for the download; blob: hands the checked runtime to the loader.
      // These are data (fetch), never scripts: script-src stays as it is. If they are blocked the page falls back to the app's own copies.
      'connect-src': ["'self'", 'blob:', 'https://cdn.jsdelivr.net', 'https://storage.googleapis.com'],
      'worker-src': ["'self'", 'blob:'],
      'object-src': ["'none'"], 'base-uri': ["'self'"], 'form-action': ["'self'"], 'frame-ancestors': ["'self'"],
    },
  } : false,
  strictTransportSecurity: { maxAge: 31536000, includeSubDomains: true },
  crossOriginEmbedderPolicy: false,
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' }, // helmet's default (no-referrer) makes YouTube refuse embeds (error 153)
}));
// Only the camera (exam proctoring) is ever used; the rest of the powerful browser features stay off for this site and for anything it embeds.
app.use((_req, res, next) => {
  res.set('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), midi=(), display-capture=(), clipboard-read=(), interest-cohort=()');
  next();
});
// Answers carry personal data (marks, messages, attendance): browsers and shared computers must not keep a copy.
app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
app.use(cors({ origin: env.clientOrigin.split(',').map((o) => o.trim()).filter((o) => o && o !== '*'), credentials: false, maxAge: 86400 }));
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
