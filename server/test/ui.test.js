// Advanced UI control: custom roles, builder pages, forms, navigation and screen-component control.
const test = require('node:test');
const assert = require('node:assert/strict');

const BASE = process.env.API_URL || 'http://localhost:4000/api';
const call = async (method, path, body, tok) => {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
};
const raw = async (method, path, buf, tok, extra = {}) => {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/octet-stream', authorization: `Bearer ${tok}`, ...extra }, body: buf });
  const ct = res.headers.get('content-type') || '';
  return { status: res.status, body: ct.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
};
const login = async (regId, pw = 'veda@123') => (await call('POST', '/auth/login', { regId, password: pw })).body;
const STAMP = Date.now() % 100000;
const ctx = {};

test.before(async () => { ctx.admin = (await call('POST', '/auth/unlock-tools', { phrase: 'jujubi' }, (await login('ADMIN01')).token)).body.token; // the Admin's hidden tools need the access code
  ctx.adminLocked = (await login('ADMIN01')).token; ctx.stu = (await login('VA22CSE1047')).token; ctx.hod = (await login('HOD001')).token; });

test('hidden tools: UI Builder and Certificate Template open only with the access code', async () => {
  const tools = [['GET', '/admin/ui/registry'], ['GET', '/admin/ui/pages'], ['GET', '/admin/ui/submissions'], ['GET', '/admin/layouts/student'], ['PUT', '/admin/certificate/template'], ['DELETE', '/admin/certificate/template']];
  for (const [m, p] of tools) {
    const locked = await call(m, p, m === 'PUT' ? {} : null, ctx.adminLocked);
    assert.equal(locked.status, 403, m + ' ' + p + ' is refused without the code');
    assert.equal(locked.body.error.code, 'tools_locked');
  }
  assert.equal((await call('GET', '/admin/ui/registry', null, ctx.admin)).status, 200);
  // everyone still reads what the tools produce: pages, home layouts, the certificate design
  assert.equal((await call('GET', '/certificate/template', null, ctx.stu)).status, 200);
  assert.equal((await call('GET', '/ui/config', null, ctx.adminLocked)).status, 200);
  // wrong codes unlock nothing, say nothing, and are rate limited; only the Admin can try at all
  const t = (await login('ADMIN01')).token;
  const wrong = await call('POST', '/auth/unlock-tools', { phrase: 'nope' }, t);
  assert.deepEqual(wrong.body, { unlocked: false });
  assert.equal((await call('POST', '/auth/unlock-tools', {}, t)).body.unlocked, false);
  assert.equal((await call('POST', '/auth/unlock-tools', { phrase: 'Jujubi' }, t)).body.unlocked, false, 'the code is case sensitive');
  assert.equal((await call('GET', '/admin/ui/registry', null, t)).status, 403, 'a wrong code left the sign-in locked');
  assert.equal((await call('POST', '/auth/unlock-tools', { phrase: 'jujubi' }, ctx.stu)).status, 403);
  assert.equal((await call('POST', '/auth/unlock-tools', { phrase: 'jujubi' }, ctx.hod)).status, 403);
  // the right code: a new token; /auth/me says so; the old token stays locked; switching role keeps it; hiding again locks it
  const ok = await call('POST', '/auth/unlock-tools', { phrase: ' jujubi ' }, t);
  assert.equal(ok.body.unlocked, true); assert.equal(ok.body.user.toolsUnlocked, true);
  assert.equal((await call('GET', '/admin/ui/registry', null, ok.body.token)).status, 200);
  assert.equal((await call('GET', '/auth/me', null, ok.body.token)).body.user.toolsUnlocked, true);
  assert.equal((await call('GET', '/auth/me', null, t)).body.user.toolsUnlocked, false);
  const sw = await call('POST', '/auth/switch-role', { role: 'admin' }, ok.body.token);
  assert.equal(sw.body.user.toolsUnlocked, true); assert.equal((await call('GET', '/admin/ui/registry', null, sw.body.token)).status, 200);
  const hidden = await call('DELETE', '/auth/unlock-tools', null, sw.body.token);
  assert.equal(hidden.body.user.toolsUnlocked, false);
  assert.equal((await call('GET', '/admin/ui/registry', null, hidden.body.token)).status, 403);
  // five WRONG tries a minute per account: the sixth is refused, and then even the right code waits. A throw-away Admin is used so the shared demo Admin is not locked out.
  const reg = 'RL' + STAMP;
  assert.equal((await call('POST', '/users', { regId: reg, name: 'Rate Test', roles: ['admin'], departmentIds: [1] }, ctx.adminLocked)).status, 201);
  const u = (await login(reg, 'Srivasavi@123')).token; let last;
  for (let i = 0; i < 7; i++) last = await call('POST', '/auth/unlock-tools', { phrase: 'try' + i }, u);
  assert.equal(last.status, 429);
  assert.equal((await call('POST', '/auth/unlock-tools', { phrase: 'jujubi' }, u)).status, 429, 'even the right code waits for the limit to pass');
});

test('custom role: admin adds a role, assigns a user, the role gets its own identity', async () => {
  assert.equal((await call('POST', '/admin/ui/roles', { key: 'librarian', label: 'Librarian' }, ctx.hod)).status, 403);
  assert.equal((await call('POST', '/admin/ui/roles', { key: 'Bad Key', label: 'x' }, ctx.admin)).status, 400);
  const mk = await call('POST', '/admin/ui/roles', { key: 'librarian', label: 'Librarian' }, ctx.admin);
  assert.ok([201, 409].includes(mk.status));
  assert.equal((await call('POST', '/admin/ui/roles', { key: 'librarian', label: 'Librarian' }, ctx.admin)).status, 409);
  const depts = (await call('GET', '/meta/departments', null, ctx.admin)).body;
  assert.ok(depts.roles.includes('librarian') && depts.manageable.includes('librarian'));
  const regId = `LIB${STAMP}`;
  const u = await call('POST', '/users', { regId, name: 'Lakshmi Librarian', roles: ['librarian'], departmentIds: [depts.departments[0].id], password: 'veda@123' }, ctx.admin);
  assert.equal(u.status, 201);
  assert.equal((await call('POST', '/users', { regId: `LIB${STAMP}x`, name: 'Nope', roles: ['librarian'], departmentIds: [depts.departments[0].id] }, ctx.hod)).status, 403); // HOD cannot assign it
  const l = await login(regId);
  assert.equal(l.user.activeRole, 'librarian');
  assert.equal(l.user.roleLabels.librarian, 'Librarian');
  ctx.lib = l.token;
  assert.equal((await call('DELETE', '/admin/ui/roles/librarian', null, ctx.admin)).status, 409); // in use
  assert.equal((await call('DELETE', '/admin/ui/roles/student', null, ctx.admin)).status, 403); // built-in
});

test('builder pages: validation, sanitising, role-scoped visibility', async () => {
  const layout = [
    { id: 'h', type: 'heading', span: 12, props: { text: 'Library desk', level: 1 } },
    { id: 'r', type: 'richtext', span: 12, props: { html: '<p>Hello <b>team</b><script>alert(1)</script><a href="javascript:alert(2)">x</a></p>' } },
    { id: 'card', type: 'card', span: 12, props: { title: 'Book request' }, children: [
      { id: 'f1', type: 'textbox', props: { name: 'title', label: 'Book title', required: true, maxLength: 80 }, slot: 0 },
      { id: 'f2', type: 'textbox', props: { name: 'email', label: 'Email', inputType: 'email' }, slot: 0 },
      { id: 'f3', type: 'date', props: { name: 'needed', label: 'Needed by', mode: 'date', required: true }, slot: 0 },
      { id: 'f4', type: 'select', props: { name: 'branch', label: 'Branch', options: ['CSE', 'ECE'] }, slot: 0 },
      { id: 'f5', type: 'editor', props: { name: 'notes', label: 'Notes' }, slot: 0 },
      { id: 'f6', type: 'rating', props: { name: 'urgency', label: 'Urgency', max: 5 }, slot: 0 },
      { id: 'f7', type: 'file', props: { name: 'scan', label: 'Reference', accept: 'pdf' }, slot: 0 },
      { id: 'b', type: 'button', props: { label: 'Send request', kind: 'submit' }, slot: 0 },
    ] },
  ];
  assert.equal((await call('POST', '/admin/ui/pages', { slug: 'Bad Slug', title: 'x', layout: [] }, ctx.admin)).status, 400);
  assert.equal((await call('POST', '/admin/ui/pages', { slug: 'bad-type', title: 'Bad', layout: [{ type: 'script', props: {} }] }, ctx.admin)).status, 400);
  let deep = { type: 'card', props: {}, children: [] };
  for (let i = 0; i < 13; i++) deep = { type: 'card', props: {}, children: [deep] }; // 14 levels: beyond the server cap of 12
  assert.equal((await call('POST', '/admin/ui/pages', { slug: 'too-deep', title: 'Deep', layout: [deep] }, ctx.admin)).status, 400);
  assert.equal((await call('POST', '/admin/ui/pages', { slug: 'bad-role', title: 'Bad', roles: ['nope'], layout: [] }, ctx.admin)).status, 400);

  const slug = `library-desk-${STAMP}`;
  const made = await call('POST', '/admin/ui/pages', { slug, title: 'Library Desk', icon: 'book', roles: ['librarian'], published: false, layout }, ctx.admin);
  assert.equal(made.status, 201);
  ctx.pageId = made.body.id; ctx.slug = slug;
  assert.equal((await call('GET', `/ui/pages/${slug}`, null, ctx.lib)).status, 404); // unpublished
  const saved = (await call('GET', `/admin/ui/pages/${ctx.pageId}`, null, ctx.admin)).body.page;
  assert.ok(!saved.layout[1].props.html.includes('<script'));
  assert.ok(!saved.layout[1].props.html.includes('javascript:'));
  assert.equal(saved.layout[2].children.length, 8);
  assert.equal((await call('PUT', `/admin/ui/pages/${ctx.pageId}`, { title: 'Library Desk', icon: 'book', roles: ['librarian'], published: true, layout: saved.layout }, ctx.admin)).status, 200);

  const p = (await call('GET', `/ui/pages/${slug}`, null, ctx.lib)).body.page;
  assert.equal(p.hasSubmit, true);
  assert.equal((await call('GET', `/ui/pages/${slug}`, null, ctx.stu)).status, 404); // other roles cannot open it
  const cfg = (await call('GET', '/ui/config', null, ctx.lib)).body;
  assert.ok(cfg.pages.some((x) => x.slug === slug && x.title === 'Library Desk'));
  assert.ok(!(await call('GET', '/ui/config', null, ctx.stu)).body.pages.some((x) => x.slug === slug));
});

test('builder pages: unique field names, an audience when published, sidebar updates at once', async () => {
  const dup = [{ id: 'a', type: 'textbox', props: { name: 'email', label: 'A' } }, { id: 'b', type: 'textbox', props: { name: 'email', label: 'B' } }];
  assert.equal((await call('POST', '/admin/ui/pages', { slug: 'dup-names-' + STAMP, title: 'Dup', roles: ['admin'], published: true, layout: dup }, ctx.admin)).status, 400);
  const one = [{ id: 'h', type: 'heading', props: { text: 'Hi' } }];
  assert.equal((await call('POST', '/admin/ui/pages', { slug: 'no-aud-' + STAMP, title: 'No audience', roles: [], published: true, layout: one }, ctx.admin)).status, 400);
  // a draft may have no audience yet
  const draft = await call('POST', '/admin/ui/pages', { slug: 'draft-' + STAMP, title: 'Draft', roles: [], published: false, layout: one }, ctx.admin);
  assert.equal(draft.status, 201);
  // the sidebar list is cached per role: publishing, un-publishing and deleting must show up on the very next config call
  const slugs = async () => (await call('GET', '/ui/config', null, ctx.admin)).body.pages.map((p) => p.slug);
  assert.ok(!(await slugs()).includes('draft-' + STAMP));
  assert.equal((await call('PUT', '/admin/ui/pages/' + draft.body.id, { title: 'Draft', roles: ['admin'], published: true, layout: one }, ctx.admin)).status, 200);
  assert.ok((await slugs()).includes('draft-' + STAMP), 'a newly published page appears in the sidebar config immediately');
  assert.equal((await call('PUT', '/admin/ui/pages/' + draft.body.id, { title: 'Draft', roles: ['admin'], published: false, layout: one }, ctx.admin)).status, 200);
  assert.ok(!(await slugs()).includes('draft-' + STAMP));
  assert.equal((await call('DELETE', '/admin/ui/pages/' + draft.body.id, null, ctx.admin)).status, 200);
});

test('button actions: link, submit, next, previous, reset, back; Steps container with its own slots', async () => {
  const mk = (id, action, extra = {}) => ({ id, type: 'button', slot: 0, props: { label: id, action, ...extra } });
  const layout = [{ id: 'st', type: 'steps', props: { titles: ['One', 'Two', 'Three'], progress: 'bar' }, children: [
    { id: 'f1', type: 'textbox', slot: 0, props: { name: 'a', label: 'A', required: true } }, { ...mk('nx', 'next', { validate: false }), slot: 0 },
    { ...mk('pv', 'prev'), slot: 1 }, { ...mk('rs', 'reset'), slot: 1 }, { ...mk('bk', 'back'), slot: 2 }, { ...mk('go', 'submit', { success: 'Sent' }), slot: 2 }, { ...mk('lk', 'link', { href: '/notices' }), slot: 9 },
  ] }, { id: 'old', type: 'button', props: { label: 'Legacy', kind: 'submit' } }, { id: 'weird', type: 'button', props: { label: 'Weird', action: 'explode' } }];
  const made = await call('POST', '/admin/ui/pages', { slug: 'actions-' + STAMP, title: 'Actions', roles: ['admin'], published: true, layout }, ctx.admin);
  assert.equal(made.status, 201);
  const page = (await call('GET', '/admin/ui/pages/' + made.body.id, null, ctx.admin)).body.page.layout;
  const steps = page[0], by = (id) => steps.children.find((c) => c.id === id) || page.find((c) => c.id === id);
  assert.equal(steps.props.progress, 'bar'); assert.equal(steps.children.find((c) => c.id === 'lk').slot, 2, 'a slot past the last step is clamped');
  assert.deepEqual(['nx', 'pv', 'rs', 'bk', 'go', 'lk'].map((id) => by(id).props.action), ['next', 'prev', 'reset', 'back', 'submit', 'link']);
  assert.equal(by('nx').props.validate, false);
  assert.equal(by('old').props.action, 'submit', 'older pages that only have kind: submit still mean submit');
  assert.equal(by('old').props.kind, 'submit');
  assert.equal(by('weird').props.action, 'link', 'an unknown action falls back to a link');
  // a page whose only submit button is inside a Steps container is still a form
  const shown = (await call('GET', '/ui/pages/actions-' + STAMP, null, ctx.admin)).body.page;
  assert.equal(shown.hasSubmit, true);
  assert.equal((await call('POST', '/admin/ui/pages', { slug: 'steps-one-' + STAMP, title: 'One step', roles: ['admin'], layout: [{ type: 'steps', props: { titles: ['Only'] }, children: [] }] }, ctx.admin)).status, 201);
  const one = (await call('GET', '/admin/ui/pages', null, ctx.admin)).body.pages.find((p) => p.slug === 'steps-one-' + STAMP);
  const oneLayout = (await call('GET', '/admin/ui/pages/' + one.id, null, ctx.admin)).body.page.layout[0];
  assert.equal(oneLayout.props.titles.length, 2, 'a Steps container always has at least two steps');
  for (const id of [made.body.id, one.id]) assert.equal((await call('DELETE', '/admin/ui/pages/' + id, null, ctx.admin)).status, 200);
});

test('statistics: pie charts and new data sources, college statistics visible to leadership only', async () => {
  const stats = await call('GET', '/analytics/stats', null, ctx.admin);
  assert.equal(stats.status, 200);
  for (const k of ['studentsByDept', 'roleSplit', 'quizBands', 'quizOutcome', 'completion', 'attendanceBands', 'loginsByWeekday', 'certificatesByMonth', 'topCourses', 'enrolmentsByDept']) assert.ok(Array.isArray(stats.body.sets[k]), k + ' is a list');
  assert.ok(stats.body.sets.studentsByDept.every((r) => r.dept && typeof r.value === 'number'), 'rows carry their department so page filters can narrow them');
  assert.equal((await call('GET', '/analytics/stats', null, ctx.stu)).status, 403);
  const hod = await call('GET', '/analytics/stats', null, ctx.hod);
  assert.equal(hod.status, 200);
  assert.ok(hod.body.departments.length <= stats.body.departments.length, 'an HOD sees only their own departments');
  const pie = (props) => [{ id: 'p', type: 'pie', props }];
  const mk = (slug, layout) => call('POST', '/admin/ui/pages', { slug: slug + STAMP, title: 'Stats ' + slug, roles: ['admin'], published: false, layout }, ctx.admin);
  assert.equal((await mk('pie-bad-', pie({ source: 'nope' }))).status, 400);
  assert.equal((await mk('metric-bad-', [{ type: 'metric', props: { source: 'nope' } }])).status, 400);
  const ok = await mk('pie-ok-', [...pie({ title: 'Who', source: 'roleSplit', variant: 'pie', maxSlices: 99, legend: false, bind: 'dept' }), { id: 'm', type: 'metric', props: { source: 'passRate', label: 'Pass rate' } }, { id: 'c', type: 'chart', props: { source: 'loginsByWeekday' } }, { id: 't', type: 'table', props: { source: 'quizBandsByDept' } }]);
  assert.equal(ok.status, 201);
  const back = (await call('GET', '/admin/ui/pages/' + ok.body.id, null, ctx.admin)).body.page.layout[0];
  assert.deepEqual([back.props.variant, back.props.maxSlices, back.props.legend], ['pie', 8, false], 'slice count is clamped');
  assert.equal((await call('DELETE', '/admin/ui/pages/' + ok.body.id, null, ctx.admin)).status, 200);
});

test('forms: server validates every field and stores the submission', async () => {
  const T = `page:${ctx.slug}`;
  const ok = { title: 'Algorithms', email: 'a@b.co', needed: '2026-12-01', branch: 'CSE', notes: '<p>hi<script>x</script></p>', urgency: 4 };
  const post = (data, tok = ctx.lib) => call('POST', '/ui/submit', { target: T, data }, tok);
  assert.equal((await post({ ...ok, title: '' })).status, 400);              // required
  assert.equal((await post({ ...ok, email: 'nope' })).status, 400);          // email
  assert.equal((await post({ ...ok, needed: '01/12/2026' })).status, 400);   // date format
  assert.equal((await post({ ...ok, branch: 'MECH' })).status, 400);         // not an option
  assert.equal((await post({ ...ok, urgency: 9 })).status, 400);             // rating range
  assert.equal((await post(ok, ctx.stu)).status, 404);                       // wrong role
  assert.equal((await raw('POST', '/ui/upload', Buffer.from('not a file'), ctx.lib, { 'x-file-name': 'a.pdf' })).status, 400);
  const up = await raw('POST', '/ui/upload', Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(100, 1)]), ctx.lib, { 'x-file-name': 'ref.pdf' });
  assert.equal(up.status, 201);
  assert.equal((await post({ ...ok, scan: { path: '../../etc/passwd', name: 'x' } })).status, 400);
  assert.equal((await post({ ...ok, scan: up.body, unknownField: 'ignored' })).status, 201);
  const list = (await call('GET', `/admin/ui/submissions?target=${encodeURIComponent(T)}`, null, ctx.admin)).body.submissions;
  assert.equal(list.length, 1);
  assert.equal(list[0].data.title, 'Algorithms');
  assert.ok(!list[0].data.notes.includes('<script'));
  assert.equal(list[0].data.unknownField, undefined);
  assert.equal((await call('GET', '/admin/ui/submissions', null, ctx.hod)).status, 403);
  assert.equal((await raw('GET', `/admin/ui/files/${up.body.path.replace('uploads/', '')}`, undefined, ctx.admin)).status, 200);
});

test('navigation control: rename, reorder, hide tabs per role; Personal Information stays', async () => {
  const items = [{ key: 'tests', label: 'Exams', icon: 'flag', position: 0, visible: true }, { key: 'achievements', visible: false }, { key: `page:${ctx.slug}`, label: 'Desk', position: 5, visible: true }];
  assert.equal((await call('PUT', '/admin/ui/nav/student', { items: [{ key: 'profile', visible: false }] }, ctx.admin)).status, 400);
  assert.equal((await call('PUT', '/admin/ui/nav/student', { items: [{ key: 'nope', visible: true }] }, ctx.admin)).status, 400);
  assert.equal((await call('PUT', '/admin/ui/nav/admin', { items: [{ key: 'builder', visible: false }] }, ctx.admin)).status, 400); // the admin cannot lock themselves out
  assert.equal((await call('PUT', '/admin/ui/nav/student', { items }, ctx.admin)).status, 200);
  const nav = (await call('GET', '/ui/config', null, ctx.stu)).body.nav;
  assert.equal(nav.find((n) => n.key === 'tests').label, 'Exams');
  assert.equal(nav.find((n) => n.key === 'achievements').visible, false);
  assert.equal((await call('GET', '/ui/config', null, ctx.hod)).body.nav.length, 0); // other roles untouched
  await call('PUT', '/admin/ui/nav/student', { items: [] }, ctx.admin);
  assert.equal((await call('GET', '/ui/config', null, ctx.stu)).body.nav.length, 0);
});

test('screen components: hide parts of built-in screens per role', async () => {
  assert.equal((await call('PUT', '/admin/ui/blocks/student', { hidden: ['not.a.block'] }, ctx.admin)).status, 400);
  assert.equal((await call('PUT', '/admin/ui/blocks/student', { hidden: ['ach.leaderboard', 'topbar.theme'] }, ctx.admin)).status, 200);
  assert.deepEqual((await call('GET', '/ui/config', null, ctx.stu)).body.hiddenBlocks.sort(), ['ach.leaderboard', 'topbar.theme']);
  assert.deepEqual((await call('GET', '/ui/config', null, ctx.hod)).body.hiddenBlocks, []);
  const reg = (await call('GET', '/admin/ui/registry', null, ctx.admin)).body;
  assert.ok(reg.blocks.length >= 20 && reg.navItems.users && reg.roles.some((r) => r.key === 'librarian'));
  await call('PUT', '/admin/ui/blocks/student', { hidden: [] }, ctx.admin);
});

test('builder v2: deep nesting, flex/grid, fluid size and filters validate', async () => {
  const deep = { type: 'flex', props: { direction: 'column', gap: 8 }, size: { pref: 50, min: 120, max: 900 }, children: [{ type: 'grid', props: { minSize: 200 }, children: [{ type: 'card', props: { title: 'x' }, children: [
    { type: 'search', props: { stateKey: 'q' } }, { type: 'filterselect', props: { stateKey: 'dept', optionsFrom: 'departments' } }, { type: 'daterange', props: { stateKey: 'dates' } }, { type: 'tagfilter', props: { stateKey: 'tags', optionsFrom: 'custom', options: ['a', 'b'] } },
    { type: 'table', props: { source: 'departments', bind: 'q' } }, { type: 'chart', props: { source: 'loginTrend', bind: 'dates' } }] }] }] };
  const mk = await call('POST', '/admin/ui/pages', { slug: `v2-${STAMP}`, title: 'V2', icon: 'file', roles: ['admin'], published: true, layout: [deep] }, ctx.admin);
  assert.equal(mk.status, 201);
  const got = (await call('GET', `/admin/ui/pages/${mk.body.id}`, null, ctx.admin)).body.page.layout[0];
  assert.deepEqual(got.size, { pref: 50, min: 120, max: 900 });
  assert.equal(got.children[0].children[0].children.length, 6);
  assert.equal(got.children[0].children[0].children[4].props.bind, 'q');
  const bad = await call('PUT', `/admin/ui/pages/${mk.body.id}`, { slug: `v2-${STAMP}`, title: 'V2', icon: 'file', roles: ['admin'], published: true, layout: [{ type: 'flex', props: {}, size: { pref: 'abc' } }] }, ctx.admin);
  assert.equal(bad.status, 200); // an unusable size is dropped, not stored
  assert.equal((await call('GET', `/admin/ui/pages/${mk.body.id}`, null, ctx.admin)).body.page.layout[0].size, undefined);
  await call('DELETE', `/admin/ui/pages/${mk.body.id}`, null, ctx.admin);
});

test('screen components: order, fluid width and replacement widgets per role', async () => {
  const items = [{ key: 'ach.xp', position: 0, size: { pref: 50, min: 200 } }, { key: 'ach.streak', position: 10, size: { pref: 50 } },
    { key: 'ach.badges', position: 20, layout: [{ type: 'heading', props: { text: 'Custom badges' } }] }];
  assert.equal((await call('PUT', '/admin/ui/block-layout/student', { items: [{ key: 'nope' }] }, ctx.admin)).status, 400);
  assert.equal((await call('PUT', '/admin/ui/block-layout/student', { items: [{ key: 'ach.badges', layout: [{ type: 'button', props: { kind: 'submit', label: 'x' } }] }] }, ctx.admin)).status, 400);
  assert.equal((await call('PUT', '/admin/ui/block-layout/student', { items }, ctx.stu)).status, 403);
  assert.equal((await call('PUT', '/admin/ui/block-layout/student', { items }, ctx.admin)).status, 200);
  const cfg = (await call('GET', '/ui/config', null, ctx.stu)).body.blockLayout;
  assert.equal(cfg.find((b) => b.key === 'ach.xp').size.pref, 50);
  assert.equal(cfg.find((b) => b.key === 'ach.badges').layout[0].props.text, 'Custom badges');
  assert.deepEqual((await call('GET', '/ui/config', null, ctx.hod)).body.blockLayout, []);
  assert.equal((await call('PUT', '/admin/ui/block-layout/student', { items: [] }, ctx.admin)).status, 200);
  assert.deepEqual((await call('GET', '/ui/config', null, ctx.stu)).body.blockLayout, []);
});

test('cleanup: delete the page', async () => {
  assert.equal((await call('DELETE', `/admin/ui/pages/${ctx.pageId}`, null, ctx.admin)).status, 200);
  assert.equal((await call('GET', `/ui/pages/${ctx.slug}`, null, ctx.lib)).status, 404);
});
