// Installs (or refreshes) the "College statistics" page: pie / donut charts, summary cards, bar charts, tables, filters, tabs and a
// request-a-report wizard, all made of UI Builder components and saved through the same service the builder uses, so the page opens and
// edits in  UI Builder > Pages & dashboards  like any page you made by hand.
//   node server/db/seed_stats_page.js            (uses the database in server/.env; safe to run again: it replaces the page of the same address)
const { pool } = require('../src/config/db');
const db = require('../src/config/db');
const ui = require('../src/services/uiService');

const SLUG = 'college-statistics';
const ROLES = ['admin', 'principal', 'management', 'hod'];

let n = 0;
const node = (type, props = {}, extra = {}) => ({ id: `${type.slice(0, 4)}${++n}`, type, props, ...extra });
const into = (list, slot = 0) => list.map((c) => ({ ...c, slot }));
const grid = (list, minSize = 300) => node('grid', { minSize, gap: 14 }, { children: into(list) });
const pie = (title, source, extra = {}) => node('pie', { title, source, variant: 'donut', maxSlices: 6, legend: true, bind: 'dept', ...extra });
const bar = (title, source, bind = 'dept') => node('chart', { title, source, bind });
const metric = (label, source) => node('metric', { label, source, bind: 'dept' });
const table = (title, source) => node('table', { title, source, bind: 'dept' });

(async () => {
  const depts = (await db.query('SELECT code FROM departments WHERE tenant_id = 1 ORDER BY code')).map((d) => d.code);
  const roles = (await ui.roleKeys(1)).filter((r) => ROLES.includes(r));

  const filters = node('flex', { direction: 'row', wrap: true, justify: 'start', align: 'end', gap: 14 }, { children: into([
    node('filterselect', { stateKey: 'dept', label: 'Department (cards, pies and tables)', optionsFrom: 'departments', options: [], allLabel: 'All departments' }, { size: { pref: 38, min: 240 } }),
    node('tagfilter', { stateKey: 'tags', label: 'Compare departments (bar charts)', optionsFrom: 'departments', options: [] }, { size: { pref: 60, min: 260 } }),
  ]) });

  const cards = grid([
    metric('Students', 'students'), metric('Faculty', 'faculty'), metric('Course enrolments', 'enrolments'), metric('Certificates issued (6 months)', 'certificates'),
    metric('Quizzes submitted', 'quizAttempts'), metric('Quiz pass rate', 'passRate'), metric('Hours of video watched', 'videoHours'), metric('Proctoring flags', 'proctorEvents'),
  ], 200);

  const people = [
    grid([pie('Students by department', 'studentsByDept'), pie('People by role', 'roleSplit', { variant: 'pie' }), pie('Attendance bands', 'attendanceBands')], 300),
    grid([bar('Students by department', 'studentsByDept', 'tags'), bar('Logins by weekday (last 4 weeks)', 'loginsByWeekday', 'dept')], 340),
    table('Department summary', 'departments'),
  ];
  const learning = [
    grid([pie('Course completion', 'completion'), pie('Enrolments by department', 'enrolmentsByDept', { variant: 'pie' }), pie('Most popular courses', 'topCourses')], 300),
    grid([bar('Certificates per month', 'certificatesByMonth', 'dept'), bar('Video hours by department', 'videoHours', 'tags')], 340),
    table('Most popular courses', 'topCourses'),
    table('Course completion by department', 'completionByDept'),
  ];
  const quizzes = [
    grid([pie('Quiz score bands', 'quizBands'), pie('Pass / fail', 'quizOutcome', { variant: 'pie' }), pie('Proctoring flags by kind', 'proctorEvents')], 300),
    bar('Enrolments by department', 'enrolmentsByDept', 'tags'),
    table('Quiz scores by department', 'quizBandsByDept'),
  ];
  const tabs = node('tabs', { titles: ['People', 'Learning', 'Quizzes and integrity'] }, { children: [...into(people, 0), ...into(learning, 1), ...into(quizzes, 2)] });

  // a three-step form: every button below does a different thing
  const btn = (label, action, extra = {}) => node('button', { label, action, variant: action === 'submit' ? 'gold' : action === 'next' ? 'primary' : 'default', ...extra });
  const row = (list) => node('flex', { direction: 'row', wrap: true, justify: 'end', align: 'center', gap: 10 }, { children: into(list) });
  const wizard = node('steps', { titles: ['Choose a report', 'Scope', 'Send'], progress: 'dots' }, { children: [
    ...into([
      node('select', { name: 'report_type', label: 'Which report?', options: ['Quiz results', 'Attendance', 'Course completion', 'Certificates issued', 'Proctoring flags'], required: true, help: 'The administrator receives your request in Form submissions.' }),
      node('radio', { name: 'format', label: 'Format', options: ['On screen', 'Excel file', 'PDF'], required: false }),
      row([btn('Next', 'next', { validate: true })]),
    ], 0),
    ...into([
      node('multiselect', { name: 'departments', label: 'Departments to include', options: depts.length ? depts : ['All'], required: false }),
      node('date', { name: 'from', label: 'From', mode: 'date', required: false }), node('date', { name: 'to', label: 'To', mode: 'date', required: false }),
      row([btn('Previous', 'prev'), btn('Next', 'next', { validate: true })]),
    ], 1),
    ...into([
      node('textarea', { name: 'notes', label: 'Anything we should know?', rows: 3, maxLength: 500, placeholder: 'For example: only final-year students' }),
      node('switch', { name: 'copy_me', label: 'Send me a copy' }),
      row([btn('Previous', 'prev'), btn('Clear form', 'reset'), btn('Send request', 'submit', { success: 'Request sent. The administrator will see it in Form submissions.' })]),
    ], 2),
  ] });

  const links = row([btn('Open the full analytics screen', 'link', { href: '/analytics' }), btn('Notice board', 'link', { href: '/notices', variant: 'gold' }), btn('Go back', 'back')]);

  const layout = [
    node('text', { text: 'Live numbers for every department. Use the filters to narrow the cards, pies and tables, or compare departments in the bar charts. Hover a slice to see its share.' }),
    filters, cards, tabs,
    node('card', { title: 'Request a custom report' }, { children: into([wizard]) }),
    links,
  ];

  const existing = (await ui.listPages(1)).find((p) => p.slug === SLUG);
  const body = { slug: SLUG, title: 'College statistics', icon: 'target', roles, published: true, layout };
  if (existing) { await ui.updatePage(1, existing.id, body); console.log(`Updated the "${body.title}" page (/p/${SLUG}) for: ${roles.join(', ')}`); }
  else { await ui.createPage(1, body); console.log(`Created the "${body.title}" page (/p/${SLUG}) for: ${roles.join(', ')}`); }
  await pool.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
