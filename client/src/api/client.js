// Thin REST client. Every call returns parsed JSON or throws ApiError (status + server message).
const BASE = '/api'; // same origin only: the browser never learns (or is told to call) a separate backend address
const TOKEN_KEY = 'veda.token';

export class ApiError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}

export const tokenStore = {
  get() { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } },
  set(t) { try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch { /* storage unavailable */ } },
};

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

// A read that meets "busy" (503), or a connection that was refused or dropped (status 0: a crowded campus network or a server catching up),
// is repeated up to twice after a short pause, so a burst is a small delay for the student, not an error. Only reads: a write is never repeated blindly.
async function request(method, path, body, opts = {}) {
  for (let attempt = 0; ; attempt++) {
    try { return await requestOnce(method, path, body, opts); } catch (e) {
      if (method !== 'GET' || (e.status !== 503 && e.status !== 0) || attempt >= 2) throw e;
      await new Promise((r) => setTimeout(r, 1500 + Math.random() * 2500));
    }
  }
}

async function requestOnce(method, path, body, opts = {}) {
  const token = tokenStore.get();
  let res;
  try {
    res = await fetch(BASE + path, {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      keepalive: !!opts.keepalive,
      signal: opts.signal,
    });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new ApiError(0, 'Cannot reach the server - check your connection', 'network');
  }
  if (res.status === 204) return null;
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) {
    if (res.status === 401 && path !== '/auth/login') onUnauthorized();
    throw new ApiError(res.status, data?.error?.message || res.statusText, data?.error?.code);
  }
  return data;
}

// Authenticated download (files and images need the Bearer token, so plain links cannot be used).
export async function fetchBlob(path) {
  const token = tokenStore.get();
  const res = await fetch(BASE + path, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) { let m = res.statusText; try { m = (await res.json()).error.message; } catch { /* not json */ } throw new ApiError(res.status, m); }
  return res.blob();
}

export async function uploadRaw(method, path, body, contentType, headers = {}) {
  const token = tokenStore.get();
  const res = await fetch(BASE + path, { method, headers: { 'Content-Type': contentType, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body });
  let data = null; try { data = await res.json(); } catch { /* empty */ }
  if (!res.ok) throw new ApiError(res.status, data?.error?.message || res.statusText, data?.error?.code);
  return data;
}

export const api = {
  get: (p, o) => request('GET', p, undefined, o),
  post: (p, b = {}, o) => request('POST', p, b, o),
  put: (p, b = {}, o) => request('PUT', p, b, o),
  patch: (p, b = {}, o) => request('PATCH', p, b, o),
  del: (p, o) => request('DELETE', p, undefined, o),
};
