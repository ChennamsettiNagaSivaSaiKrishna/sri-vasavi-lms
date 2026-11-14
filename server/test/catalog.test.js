// The catalogue is read one page at a time, searched and filtered by the server. Needs the API (default http://localhost:4000) and a seeded database.
const test = require('node:test');
const assert = require('node:assert/strict');

const BASE = process.env.API_URL || 'http://localhost:4000/api';
let token;
const get = async (path) => {
  const res = await fetch(BASE + path, { headers: { authorization: `Bearer ${token}` } });
  return { status: res.status, body: await res.json() };
};

test('sign in as the demo student', async () => {
  const r = await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ regId: 'VA22CSE1047', password: 'veda@123' }) });
  assert.equal(r.status, 200);
  token = (await r.json()).token;
});

test('a page carries the total, the page count and the departments to filter by', async () => {
  const { status, body } = await get('/courses/catalog');
  assert.equal(status, 200);
  assert.equal(body.page, 1);
  assert.equal(body.limit, 24);
  assert.ok(body.total >= body.courses.length && body.total >= 1);
  assert.equal(body.pages, Math.max(1, Math.ceil(body.total / body.limit)));
  assert.ok(Array.isArray(body.departments) && body.departments.length >= 1);
  assert.ok(body.courses.every((c) => c.id && c.title && typeof c.enrolled === 'boolean'));
});

test('limit and page are honoured, clamped and never negative', async () => {
  const one = (await get('/courses/catalog?limit=1&page=1')).body;
  assert.equal(one.courses.length, 1);
  assert.equal(one.pages, one.total);
  if (one.total > 1) assert.notEqual((await get('/courses/catalog?limit=1&page=2')).body.courses[0].id, one.courses[0].id);
  assert.ok((await get('/courses/catalog?limit=100000')).body.courses.length <= 48, 'a page is at most 48 courses');
  const odd = await get('/courses/catalog?page=-4&limit=abc');
  assert.equal(odd.status, 200);
  assert.equal(odd.body.page, 1);
  assert.equal((await get('/courses/catalog?page=99999')).body.courses.length, 0, 'past the last page is an empty page, not an error');
});

test('search narrows by title, code or faculty, and a department narrows to that department', async () => {
  const first = (await get('/courses/catalog?limit=1')).body.courses[0];
  const word = first.title.split(' ')[0].toLowerCase();
  const found = (await get(`/courses/catalog?q=${encodeURIComponent(word)}`)).body;
  assert.ok(found.courses.some((c) => c.id === first.id), 'the search finds the course it was made from');
  assert.equal((await get(`/courses/catalog?q=${encodeURIComponent('zzzz-no-such-course-zzzz')}`)).body.total, 0);
  const dept = (await get(`/courses/catalog?dept=${encodeURIComponent(first.department)}`)).body;
  assert.ok(dept.total >= 1 && dept.courses.every((c) => c.department === first.department));
});

test('wildcard characters in a search are plain text', async () => {
  const all = (await get('/courses/catalog?limit=1')).body.total;
  const r = (await get(`/courses/catalog?q=${encodeURIComponent('%')}`)).body;
  assert.ok(r.total < all || all === 0, 'a lone % does not match every course');
  assert.equal((await get(`/courses/catalog?q=${encodeURIComponent("'; DROP TABLE courses; --")}`)).status, 200);
});
