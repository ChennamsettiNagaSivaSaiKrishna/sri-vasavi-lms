// Opens N connections to the API at the same instant and reports how each one ended. It shows whether a burst is refused by the operating system's
// connection queue, reset, or just slow. No account is used: it asks for /api/health.
//   node burst.js --port 4011 --n 6000
const http = require('http');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > -1 ? process.argv[i + 1] : d; };
const PORT = Number(arg('port', 4011)), N = Number(arg('n', 6000));
const agent = new http.Agent({ keepAlive: false, maxSockets: Infinity });
const outcome = {}; let done = 0; const lat = [];
const t0 = Date.now();
for (let i = 0; i < N; i++) {
  const s = Date.now();
  http.get({ agent, host: '127.0.0.1', port: PORT, path: '/api/health', timeout: 30000 }, (res) => {
    res.resume(); res.on('end', () => { outcome[res.statusCode] = (outcome[res.statusCode] || 0) + 1; lat.push(Date.now() - s); if (++done === N) report(); });
  }).on('timeout', function () { this.destroy(); outcome.timeout = (outcome.timeout || 0) + 1; if (++done === N) report(); })
    .on('error', (e) => { outcome[e.code || e.message] = (outcome[e.code || e.message] || 0) + 1; if (++done === N) report(); });
}
function report() {
  lat.sort((a, b) => a - b);
  console.log(`${N} simultaneous connections in ${((Date.now() - t0) / 1000).toFixed(1)} s ->`, JSON.stringify(outcome), lat.length ? `p50 ${lat[Math.floor(lat.length / 2)]} ms, max ${lat[lat.length - 1]} ms` : '');
  process.exit(0);
}
