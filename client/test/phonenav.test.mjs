// The phone bar: at most five buttons with words, the rest in More, nothing twice, and the admin's own menu settings still respected.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildNav, phoneNav } from '../src/utils/nav.js';

const phone = (role, ui, unlocked) => phoneNav(role, buildNav(role, ui, unlocked));
const words = (l) => l.map((n) => n.tab);
const routes = (l) => l.map((n) => n.route);

test('every built-in role gets at most five buttons, each with a short word', () => {
  for (const role of ['student', 'faculty', 'admin', 'hod', 'principal', 'management']) {
    const { tabs } = phone(role);
    assert.ok(tabs.length <= 5 && tabs.length >= 1, role);
    assert.ok(tabs.every((t) => t.tab && t.tab.length <= 12), `${role}: ${words(tabs)}`);
  }
  assert.deepEqual(words(phone('student').tabs), ['Home', 'Courses', 'Tests', 'Rewards', 'Me']);
  assert.deepEqual(phone('student').more, [], 'students need no More');
  assert.deepEqual(words(phone('faculty').tabs), ['Home', 'Courses', 'Quizzes', 'Students']);
  assert.deepEqual(routes(phone('faculty').more), ['leaderboard', 'paths', 'reports', 'proctoring']);
  assert.deepEqual(words(phone('admin').tabs), ['Home', 'Users', 'Subjects', 'Quizzes']);
  assert.deepEqual(routes(phone('admin').more), ['analytics', 'leaderboard', 'paths', 'notices', 'badges', 'settings']);
  assert.deepEqual(words(phone('hod').tabs), ['Home', 'Analytics', 'Users', 'Quizzes']);
  assert.deepEqual(routes(phone('hod').more), ['leaderboard', 'subjects', 'paths']);
});

test('nothing twice: Messages live in the top bar, staff reach their profile from More, Global Parameters gets its own icon', () => {
  for (const role of ['faculty', 'admin', 'hod', 'principal', 'management']) {
    const { tabs, more } = phone(role), all = [...routes(tabs), ...routes(more)];
    assert.ok(!all.includes('messages') && !all.includes('profile'), `${role}: ${all}`);
    assert.equal(new Set(all).size, all.length, `${role}: no page twice`);
  }
  assert.ok(!routes(phone('hod').more).includes('notices'), 'the Notice Board is in the top bar');
  assert.equal(phone('admin').more.find((n) => n.route === 'settings').icon, 'sliders');
  assert.equal(phone('admin').more.find((n) => n.route === 'analytics').icon, 'target');
});

test('the admin\'s menu settings still apply: hidden stays hidden, a new name is kept, custom pages go to More, unlocked tools appear', () => {
  const ui = { nav: [{ key: 'users', visible: false }, { key: 'quizzes', label: 'Exams', visible: true }], pages: [{ slug: 'fees', title: 'Fee notes', icon: 'file' }] };
  const { tabs, more } = phone('admin', ui);
  assert.ok(![...routes(tabs), ...routes(more)].includes('users'), 'hidden');
  assert.equal(tabs.find((n) => n.route === 'quizzes').tab, 'Exams', 'renamed by the admin');
  assert.equal(tabs.length, 4, 'a hidden page is replaced from the others');
  assert.ok(routes(more).includes('page:fees'));
  assert.ok(routes(phone('admin', null, true).more).includes('builder'), 'unlocked tools appear in More');
});

test('staff always have More (name card, Appearance, Sign out), even with few pages', () => {
  assert.equal(phone('management').hasMore, true);
  assert.deepEqual(words(phone('management').tabs), ['Home', 'Analytics', 'Users', 'Leaderboard']);
  assert.deepEqual(phone('management').more, []);
  const added = phone('librarian');
  assert.deepEqual(words(added.tabs), ['Home']);
  assert.equal(added.hasMore, true, 'a role the admin added still reaches its profile through More');
  assert.equal(phone('student').hasMore, false);
});
