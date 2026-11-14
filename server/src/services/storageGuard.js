// A ceiling on stored files. Uploaded PDFs, message attachments and proctoring photos sit on a volume that is billed per GB-month; without a
// limit, one faculty member uploading large PDFs for many courses could grow the bill on their own. STORAGE_MAX_MB (default 3072 = 3 GB, about $0.45
// a month on Railway; 0 turns the check off) is the most the files may take. New uploads are refused with a clear message once it is reached.
const fsp = require('fs/promises');
const path = require('path');
const env = require('../config/env');
const { HttpError } = require('../utils/errors');

const REFRESH_MS = 10 * 60_000; // walking a folder of tens of thousands of photos is not free, so the total is re-counted every 10 minutes
let used = null;
let at = 0;

async function folderSize(dir) {
  let total = 0;
  for (const e of await fsp.readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const p = path.join(dir, e.name);
    total += e.isDirectory() ? await folderSize(p) : (await fsp.stat(p).catch(() => ({ size: 0 }))).size;
  }
  return total;
}

async function usedBytes() {
  if (used === null || Date.now() - at > REFRESH_MS) { used = await folderSize(env.storageDir); at = Date.now(); }
  return used;
}

// Call with the size of the file about to be written. Between re-counts each worker adds what it stored itself.
async function assertRoom(bytes) {
  const max = (Number(process.env.STORAGE_MAX_MB) === 0 ? 0 : Number(process.env.STORAGE_MAX_MB) || 3072) * 1024 * 1024;
  if (!max) return;
  if ((await usedBytes()) + bytes > max) throw new HttpError(507, 'File storage is full. Ask the administrator to free some space before uploading more.', 'storage_full');
  used += bytes;
}

module.exports = { assertRoom, usedBytes };
