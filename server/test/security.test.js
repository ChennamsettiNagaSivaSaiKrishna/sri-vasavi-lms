// QA hardening tests: session revocation, self-service password change, sign-in throttling, staff screens, plain-text notices.
// Same prerequisites as api.test.js (API running, freshly seeded database).
const test = require('node:test');
const assert = require('node:assert/strict');

const BASE = process.env.API_URL || 'http://localhost:4000/api';
const call = async (method, path, body, tok, headers = {}) => {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
};
const raw = async (method, path, buf, type, tok, extra = {}) => {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': type, authorization: `Bearer ${tok}`, ...extra }, body: buf });
  return { status: res.status, buf: Buffer.from(await res.arrayBuffer()) };
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const login = async (regId, pw = 'veda@123') => (await call('POST', '/auth/login', { regId, password: pw })).body;
const stamp = String(Date.now()).slice(-6);

async function newStudent(admin, tag) {
  const cse = (await call('GET', '/meta/departments', null, admin)).body.departments.find((d) => d.code === 'CSE').id;
  const r = await call('POST', '/users', { regId: `SEC${stamp}${tag}`, name: `Security ${tag}`, roles: ['student'], departmentIds: [cse], section: 'CSE-B', year: 2 }, admin);
  assert.equal(r.status, 201);
  return { regId: r.body.user.regId, id: r.body.user.id, pw: r.body.temporaryPassword };
}
// an account whose owner has already replaced the default password
async function settled(admin, tag) {
  const u = await newStudent(admin, tag);
  await call('POST', '/auth/change-password', { currentPassword: u.pw, newPassword: 'Settled-pass-1' }, (await login(u.regId, u.pw)).token);
  return { ...u, pw: 'Settled-pass-1' };
}

test('staff accounts open Achievements without an error', async () => {
  for (const who of ['ADMIN01', 'FAC1001', 'HOD001', 'PRIN001', 'MGT001']) {
    const tok = (await login(who)).token;
    assert.equal((await call('GET', '/achievements', null, tok)).status, 200, who);
    assert.equal((await call('GET', '/achievements/leaderboard', null, tok)).status, 200, who);
  }
});

test('deactivating a user ends the open session; password reset ends it too', async () => {
  const admin = (await login('ADMIN01')).token;
  const u = await newStudent(admin, 'A');
  assert.equal(u.pw, 'Srivasavi@123'); // every new account starts with the default password
  // a new account is on the default password: sign-in works, but only the password change (and /auth/me) until it is replaced
  const fresh = await login(u.regId, u.pw);
  assert.equal(fresh.user.mustChangePassword, true);
  const blocked = await call('GET', '/courses', null, fresh.token);
  assert.equal(blocked.status, 403); assert.equal(blocked.body.error.code, 'password_change_required');
  assert.equal((await call('GET', '/auth/me', null, fresh.token)).status, 200);
  const first = (await call('POST', '/auth/change-password', { currentPassword: u.pw, newPassword: 'First-own-pass1' }, fresh.token)).body.token;
  u.pw = 'First-own-pass1';
  assert.equal((await login(u.regId, u.pw)).user.mustChangePassword, false);
  assert.equal((await call('GET', '/courses', null, first)).status, 200);
  await sleep(1100); // tokens are dated to the second
  assert.equal((await call('PATCH', `/users/${u.id}/active`, { active: false }, admin)).status, 200);
  assert.equal((await call('GET', '/courses', null, first)).status, 401);
  assert.equal((await call('POST', '/auth/login', { regId: u.regId, password: u.pw })).status, 403);
  await call('PATCH', `/users/${u.id}/active`, { active: true }, admin);
  assert.equal((await call('GET', '/courses', null, first)).status, 401); // the old session stays dead
  const again = (await login(u.regId, u.pw)).token;
  assert.equal((await call('GET', '/courses', null, again)).status, 200);

  await sleep(1100);
  // the person picks their own password; a reset puts the default back (and ends the open session)
  const mine = (await call('POST', '/auth/change-password', { currentPassword: u.pw, newPassword: 'Custom-pass-77' }, again)).body.token;
  assert.equal((await call('GET', '/courses', null, mine)).status, 200);
  await sleep(1100);
  const reset = await call('POST', `/users/${u.id}/reset-password`, {}, admin);
  assert.equal(reset.body.temporaryPassword, 'Srivasavi@123');
  assert.equal((await login(u.regId, 'Srivasavi@123')).user.mustChangePassword, true); // a reset asks for a new password again
  assert.equal((await call('GET', '/courses', null, mine)).status, 401);
  assert.equal((await call('POST', '/auth/login', { regId: u.regId, password: 'Custom-pass-77' })).status, 401);
  assert.equal((await call('POST', '/auth/login', { regId: u.regId, password: 'Srivasavi@123' })).status, 200);
});

test('change password: validates, replaces the credential, ends other sessions, keeps this one', async () => {
  const admin = (await login('ADMIN01')).token;
  const u = await settled(admin, 'B');
  const a = (await login(u.regId, u.pw)).token, b = (await login(u.regId, u.pw)).token;
  await sleep(1100);
  assert.equal((await call('POST', '/auth/change-password', { currentPassword: u.pw, newPassword: 'short1' }, a)).status, 400);
  assert.equal((await call('POST', '/auth/change-password', { currentPassword: u.pw, newPassword: 'onlyletters' }, a)).status, 400);
  assert.equal((await call('POST', '/auth/change-password', { currentPassword: u.pw, newPassword: u.pw }, a)).status, 400);
  const wrong = await call('POST', '/auth/change-password', { currentPassword: 'not-it', newPassword: 'Brand-new-pass9' }, a);
  assert.equal(wrong.status, 400);
  assert.equal(wrong.body.error.code, 'wrong_password');
  const ok = await call('POST', '/auth/change-password', { currentPassword: u.pw, newPassword: 'Brand-new-pass9' }, a);
  assert.equal(ok.status, 200);
  assert.ok(ok.body.token);
  assert.equal((await call('GET', '/courses', null, ok.body.token)).status, 200); // this device carries on
  assert.equal((await call('GET', '/courses', null, a)).status, 401);            // the old token and every other device end
  assert.equal((await call('GET', '/courses', null, b)).status, 401);
  assert.equal((await call('POST', '/auth/login', { regId: u.regId, password: u.pw })).status, 401);
  assert.equal((await call('POST', '/auth/login', { regId: u.regId, password: 'Brand-new-pass9' })).status, 200);
  assert.equal((await call('POST', '/auth/change-password', { currentPassword: 'x', newPassword: 'Another-pass1' })).status, 401); // needs a session
});

test('sign-in throttling counts failures only, per account and address', async () => {
  const ip = { 'x-forwarded-for': `203.0.113.${Number(stamp.slice(-2)) + 1}` };
  const id = `NOSUCH${stamp}`;
  let last;
  for (let i = 0; i < 12; i++) last = await call('POST', '/auth/login', { regId: id, password: 'wrong' }, null, ip);
  assert.equal(last.status, 429);
  // another account from the same address is not blocked, and good sign-ins are never counted
  assert.equal((await call('POST', '/auth/login', { regId: 'VA22CSE1047', password: 'veda@123' }, null, ip)).status, 200);
  for (let i = 0; i < 15; i++) assert.equal((await call('POST', '/auth/login', { regId: 'FAC1001', password: 'veda@123' }, null, ip)).status, 200);
});

test('faculty can open the PDF they uploaded; other faculty cannot', async () => {
  const fac = (await login('FAC1001')).token, hod = (await login('HOD001')).token, other = (await login('HOD002')).token;
  const cse = (await call('GET', '/meta/departments', null, hod)).body.departments.find((d) => d.code === 'CSE').id;
  const facId = (await call('GET', `/subjects/faculty?departmentId=${cse}`, null, hod)).body.faculty.find((f) => f.regId === 'FAC1001').id;
  const cid = (await call('POST', '/subjects', { title: 'Security PDF subject', code: `SP${stamp}`, departmentId: cse, facultyId: facId }, hod)).body.id;
  const unit = (await call('POST', `/author/courses/${cid}/units`, { title: 'Unit A' }, fac)).body.id;
  const topic = (await call('POST', `/author/units/${unit}/topics`, { type: 'material', title: 'Sheet', pages: 2 }, fac)).body.id;
  const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(120, 66)]);
  assert.equal((await raw('PUT', `/author/topics/${topic}/file`, pdf, 'application/pdf', fac, { 'x-file-name': 'a.pdf' })).status, 200);
  const got = await raw('GET', `/topics/${topic}/file`, undefined, 'application/json', fac);
  assert.equal(got.status, 200);
  assert.equal(got.buf.subarray(0, 4).toString(), '%PDF');
  const sw = (await call('POST', '/auth/switch-role', { role: 'faculty' }, other)).body.token; // HOD002 also holds faculty but does not own this subject
  assert.equal((await raw('GET', `/topics/${topic}/file`, undefined, 'application/json', sw)).status, 403);
});

test('avatar: presets and well-formed 3D clay codes are accepted, anything else is refused', async () => {
  for (const who of ['VA22CSE1047', 'FAC1001', 'ADMIN01']) {
    const tok = (await login(who)).token;
    const code = '3d.2.curly.4.grin.round.3.1';
    assert.equal((await call('PUT', '/profile/avatar', { avatar: code }, tok)).status, 200, who);
    assert.equal((await call('GET', '/profile', null, tok)).body.user.avatar, code);
    assert.equal((await call('PUT', '/profile/avatar', { avatar: 'coder' }, tok)).status, 200);
    for (const bad of ['3d.9.short.0.smile.none.0.0', '3d.1.mohawk.0.smile.none.0.0', '3d.1.short.0.smile.none.0', '3d.1.short.0.smile.none.0.7', '<img src=x>', 'robot', '', null, 5]) {
      assert.equal((await call('PUT', '/profile/avatar', { avatar: bad }, tok)).status, 400, String(bad));
    }
    assert.equal((await call('GET', '/profile', null, tok)).body.user.avatar, 'coder'); // refused values changed nothing
  }
  await call('PUT', '/profile/avatar', { avatar: 'scholar' }, (await login('VA22CSE1047')).token);
});

test('notices and messages are stored as plain text', async () => {
  const mgt = (await login('MGT001')).token, stu = (await login('VA22CSE1047')).token;
  const n = await call('POST', '/notices', { category: 'event', title: 'Plain <b>title</b>', body: 'Fine <script>alert(1)</script>text a < b' }, mgt);
  assert.equal(n.status, 201);
  const mine = (await call('GET', '/notices', null, stu)).body.notices.find((x) => x.id === n.body.id);
  assert.equal(mine.title, 'Plain title');
  assert.ok(!/<script|<b>/i.test(mine.body));
  assert.ok(mine.body.includes('a < b'));
  await call('DELETE', `/notices/${n.body.id}`, null, mgt);
});
