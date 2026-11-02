// Records created by one spec are read by the next (ids, temporary passwords). Stored next to the specs, never committed.
const fs = require('fs'); const path = require('path');
const FILE = path.join(__dirname, '..', '.state.json');
const read = () => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return {}; } };
const write = (patch) => { const s = { ...read(), ...patch }; fs.writeFileSync(FILE, JSON.stringify(s, null, 2)); return s; };
const run = () => (read().run || write({ run: String(Date.now()).slice(-6) }).run);
module.exports = { read, write, run };
