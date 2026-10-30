import { icon, hydrateIcons } from './icons.js';
import {
  store, student, personalDefaults, courses, coursePct, unitPct, unitUnlocked, courseCounts, topicDone, markTopic, UNLOCK_AT,
  tests, xp, streak, badges, leaderboard, pastCertificates, activityYear,
} from './data.js';
import { toast, modal, fmt, esc, initTooltips, avatarSVG, AVATARS, ring } from './ui.js';
import { mountPlayer } from './player.js';
import { renderExam } from './exam.js';

const main = document.getElementById('main');
const sidebar = document.getElementById('sidebar');
let teardown = null;
let saraswati = null;

const personal = () => ({ ...personalDefaults, ...store.get('veda.personal', {}) });

// ---------------- Sidebar ----------------
function initSidebar() {
  hydrateIcons(sidebar);
  const btn = document.getElementById('sbToggle');
  const apply = (collapsed) => {
    sidebar.classList.toggle('collapsed', collapsed);
    document.body.classList.toggle('sb-collapsed', collapsed);
    btn.innerHTML = icon(collapsed ? 'expand' : 'collapse');
    btn.setAttribute('aria-expanded', String(!collapsed));
    btn.setAttribute('aria-label', collapsed ? 'Expand sidebar' : 'Collapse sidebar');
    btn.dataset.tip = collapsed ? 'Expand' : '';
  };
  apply(store.get('veda.sbCollapsed', innerWidth < 900));
  btn.onclick = () => { const c = !sidebar.classList.contains('collapsed'); store.set('veda.sbCollapsed', c); apply(c); };
  paintSidebarFooter();
}
function paintSidebarFooter() {
  const a = student.attendance, safe = a > 75;
  const att = document.getElementById('sbAttendance');
  att.dataset.tip = `Attendance <b>${a}%</b> · ${safe ? 'Safe (above 75%)' : 'Below 75%'}`;
  att.innerHTML = `<span class="att-ring">${ring(a, 40, 4.5, safe ? 'var(--green)' : 'var(--red)')}<b>${Math.round(a)}</b></span>
    <span class="lbl att-text"><small>Attendance</small><b>${a}%</b></span>
    <span class="lbl badge-safe ${safe ? '' : 'risk'}">${icon(safe ? 'shield' : 'alert')}${safe ? '&gt;75% Safe' : 'At risk'}</span>`;
  const p = personal();
  const prof = document.getElementById('sbProfile');
  prof.dataset.tip = `${student.name}<br><small>${student.regId}</small>`;
  prof.innerHTML = `<span class="mini-av">${avatarSVG(p.avatar)}</span><span class="lbl mp-text"><b>${student.name}</b><small>${student.regId} · ${student.section}</small></span>`;
}
function setActiveNav(route) {
  const map = { course: 'courses', exam: 'tests' };
  sidebar.querySelectorAll('[data-route]').forEach((a) => {
    const on = a.dataset.route === (map[route] || route);
    a.classList.toggle('active', on);
    on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  });
}

// ---------------- Router ----------------
const routes = { home, courses: coursesView, course: courseDetail, achievements, profile, tests: testsView, exam };
function router() {
  const [name, arg] = (location.hash.replace(/^#\/?/, '') || 'home').split('/');
  const view = routes[name] || home;
  teardown?.(); teardown = null;
  setActiveNav(name);
  main.classList.remove('enter'); void main.offsetWidth; main.classList.add('enter');
  teardown = view(arg) || null;
  if (name !== 'course' || !arg) scrollTo({ top: 0 });
  main.focus({ preventScroll: true });
}

// ---------------- Home: scroll-driven 3D hero ----------------
function mandala(petals, r1, r2, stroke = 'currentColor') {
  let d = '';
  for (let i = 0; i < petals; i++) {
    const a = (i / petals) * Math.PI * 2, b = ((i + 0.5) / petals) * Math.PI * 2, c = ((i + 1) / petals) * Math.PI * 2;
    const p = (ang, r) => `${(200 + Math.cos(ang) * r).toFixed(1)} ${(200 + Math.sin(ang) * r).toFixed(1)}`;
    d += `M${p(a, r1)} Q${p(a, r2)} ${p(b, r2 + 18)} Q${p(c, r2)} ${p(c, r1)} `;
  }
  return `<svg viewBox="0 0 400 400" aria-hidden="true"><g fill="none" stroke="${stroke}" stroke-width="1.1"><circle cx="200" cy="200" r="${r1}"/><circle cx="200" cy="200" r="${r2 + 26}" stroke-dasharray="2 6"/><path d="${d}"/></g></svg>`;
}

function home() {
  const inProgress = courses.map((c) => ({ c, p: coursePct(c) })).filter((x) => x.p > 0 && x.p < 100).sort((a, b) => b.p - a.p)[0];
  const live = tests.find((t) => t.status === 'live');
  main.innerHTML = `
  <section class="hero" id="hero">
    <div class="hero-stage">
      <div class="hero-bg" aria-hidden="true">
        <div class="hb-stars"></div>
        <div class="hb-sun"></div>
        <div class="hb-mandala m1">${mandala(24, 120, 150)}</div>
        <div class="hb-mandala m2">${mandala(16, 70, 96)}</div>
        <div class="hb-hills"></div>
      </div>
      <div class="hero-canvas" id="heroCanvas"><div class="hero-loading">Shaping the idol…</div></div>
      <div class="hero-copy">
        <div class="chapter ch1">
          <span class="eyebrow light">ॐ ऐं सरस्वत्यै नमः</span>
          <h1 class="display">Where knowledge<br/><em>takes form.</em></h1>
          <p>Veda Academy — an institution guided by Saraswathi, the goddess of learning, music and speech.</p>
          <span class="scroll-cue">${icon('scroll')} Scroll to turn the idol</span>
        </div>
        <div class="chapter ch2">
          <span class="eyebrow light">The three gifts</span>
          <ul class="pillars">
            <li><b>Vidyā</b><span>Knowledge — your courses, units and verified study time.</span></li>
            <li><b>Vīṇā</b><span>Discipline — streaks, rhythm and the daily practice of learning.</span></li>
            <li><b>Vāk</b><span>Expression — tests, achievements and certificates you earn.</span></li>
          </ul>
        </div>
        <div class="chapter ch3">
          <span class="eyebrow light">Good evening</span>
          <h2 class="display">Welcome back,<br/>${esc(student.name.split(' ')[0])}.</h2>
          <div class="hero-stats">
            <div><b>${streak.days}</b><span>day streak</span></div>
            <div><b>${student.attendance}%</b><span>attendance</span></div>
            <div><b>Lv ${xp.level}</b><span>${xp.tier}</span></div>
          </div>
          <a class="btn btn-gold" href="#/courses">Continue learning ${icon('chevR')}</a>
        </div>
      </div>
      <div class="hero-dial" aria-hidden="true"><svg viewBox="0 0 60 60"><circle cx="30" cy="30" r="26"/><circle class="dial-fg" cx="30" cy="30" r="26"/></svg><span class="mono" id="dialDeg">0°</span></div>
      <div class="hero-petals" aria-hidden="true">${Array.from({ length: 14 }, (_, i) => `<i style="--x:${(i * 73) % 100}%;--y:${(i * 37) % 100}%;--s:${0.6 + ((i * 13) % 10) / 10};--d:${(i % 5) * 0.5}"></i>`).join('')}</div>
    </div>
  </section>

  <div class="page home-below">
    <header class="page-head"><div><span class="eyebrow">Today at a glance</span><h2 class="display">Your learning sanctum</h2></div></header>
    <div class="glance">
      ${inProgress ? `<a class="clay glance-card continue" href="#/course/${inProgress.c.id}">
        <span class="gc-ico" style="--h1:${inProgress.c.hue[0]};--h2:${inProgress.c.hue[1]}">${esc(inProgress.c.glyph)}</span>
        <div><small>Continue learning</small><b>${esc(inProgress.c.title)}</b><div class="progress"><span style="width:${inProgress.p}%"></span></div><small>${inProgress.p}% complete</small></div></a>` : ''}
      <a class="clay glance-card" href="#/achievements">${flameBadge(56)}<div><small>Learning streak</small><b>${streak.days} days</b><small class="chip chip-amber">${streak.multiplier}x XP multiplier</small></div></a>
      <a class="clay glance-card" href="#/tests"><span class="gc-ico live">${icon('clipboard')}</span><div><small>Live now</small><b>${esc(live.title)}</b><small>${esc(live.window)}</small></div></a>
      <a class="clay glance-card" href="#/profile"><span class="gc-ring">${ring(student.attendance, 56, 6)}<b>${Math.round(student.attendance)}%</b></span><div><small>Attendance</small><b>Safe zone</b><small>${(student.attendance - 75).toFixed(1)}% above the 75% line</small></div></a>
    </div>
  </div>`;

  const hero = document.getElementById('hero');
  const stage = hero.querySelector('.hero-stage');
  const chapters = [...hero.querySelectorAll('.chapter')];
  const dialDeg = document.getElementById('dialDeg');
  const band = (p, a, b) => { const fade = 0.07; return Math.max(0, Math.min(1, (p - a) / fade, (b - p) / fade)); };
  let ticking = false;
  const onScroll = () => {
    if (ticking) return; ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      const r = hero.getBoundingClientRect();
      const p = Math.max(0, Math.min(1, -r.top / (r.height - innerHeight)));
      stage.style.setProperty('--p', p.toFixed(4));
      saraswati?.setProgress(p);
      const ranges = [[-1, 0.3], [0.36, 0.64], [0.7, 2]];
      chapters.forEach((c, i) => { const o = band(p, ...ranges[i]); c.style.opacity = o; c.style.transform = `translateY(${(1 - o) * (i === 0 && p < 0.3 ? 0 : 24)}px)`; c.style.pointerEvents = o > 0.5 ? 'auto' : 'none'; });
      dialDeg.textContent = `${Math.round(p * 360)}°`;
    });
  };
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  const canvasHost = document.getElementById('heroCanvas');
  let alive = true;
  import('./saraswati.js').then(({ createSaraswati }) => {
    if (!alive) return;
    saraswati ||= createSaraswati();
    saraswati.mount(canvasHost);
    canvasHost.querySelector('.hero-loading')?.remove();
    onScroll();
  }).catch(() => { canvasHost.querySelector('.hero-loading').textContent = '3D view unavailable (WebGL or network blocked).'; });

  return () => { alive = false; removeEventListener('scroll', onScroll); saraswati?.unmount(); };
}

// ---------------- Section 1: Courses ----------------
function courseCard(c) {
  const p = coursePct(c), n = courseCounts(c);
  return `<article class="course-card clay" data-id="${c.id}" tabindex="0" role="link" aria-label="${esc(c.title)}">
    <div class="cc-cover" style="--h1:${c.hue[0]};--h2:${c.hue[1]}"><span class="cc-glyph">${esc(c.glyph)}</span><span class="cc-code">${c.code}</span><span class="cc-dept">${esc(c.department)}</span></div>
    <div class="cc-body">
      <h3>${esc(c.title)}</h3>
      <p class="cc-inst">${icon('user')} ${esc(c.instructor)} <span>· Dept. of ${esc(c.department)}</span></p>
      <div class="cc-stats"><span>${icon('video')}<b>${n.videos}</b> videos</span><span>${icon('file')}<b>${n.materials}</b> materials</span><span>${icon('layers')}<b>${n.units}</b> units</span></div>
      <div class="progress-row"><div class="progress"><span style="width:${p}%"></span></div><b>${p}%</b></div>
      <button class="btn btn-cert ${p === 100 ? 'unlocked' : ''}" data-cert="${c.id}" ${p === 100 ? '' : 'disabled'} title="${p === 100 ? 'Download your certificate' : 'Unlocks at 100% completion'}">
        ${icon(p === 100 ? 'download' : 'lock')} Download Certificate</button>
    </div></article>`;
}

function coursesView() {
  const avg = Math.round(courses.reduce((s, c) => s + coursePct(c), 0) / courses.length);
  main.innerHTML = `<div class="page">
    <header class="page-head"><div><span class="eyebrow">Section 1</span><h1 class="display">Courses &amp; Resources</h1><p class="muted">${student.programme} · ${courses.length} enrolled courses · ${avg}% average completion</p></div></header>
    <div class="course-grid">${courses.map(courseCard).join('')}</div></div>`;
  main.querySelector('.course-grid').addEventListener('click', onCourseGridClick);
  main.querySelector('.course-grid').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('.course-card')) location.hash = `#/course/${e.target.dataset.id}`; });
}
function onCourseGridClick(e) {
  const cert = e.target.closest('[data-cert]');
  if (cert) { e.stopPropagation(); if (!cert.disabled) downloadCertificate(courses.find((c) => c.id === cert.dataset.cert)); return; }
  const card = e.target.closest('.course-card');
  if (card) location.hash = `#/course/${card.dataset.id}`;
}

function courseDetail(id) {
  const c = courses.find((x) => x.id === id);
  if (!c) { location.hash = '#/courses'; return; }
  let destroyPlayer = null;
  const open = { unit: store.get(`veda.open.${id}`, null), topic: null };
  if (open.unit == null) open.unit = Math.max(0, c.units.findIndex((u, i) => unitUnlocked(c, i) && unitPct(u) < 100));

  main.innerHTML = `<div class="page">
    <a class="back" href="#/courses">${icon('arrowL')} All courses</a>
    <header class="course-hero clay" style="--h1:${c.hue[0]};--h2:${c.hue[1]}">
      <span class="ch-glyph">${esc(c.glyph)}</span>
      <div class="ch-info"><span class="eyebrow light">${c.code} · Dept. of ${esc(c.department)}</span><h1 class="display">${esc(c.title)}</h1><p>${icon('user')} ${esc(c.instructor)}</p></div>
      <div class="ch-prog" id="chProg"></div>
    </header>
    <p class="unlock-note">${icon('lock')} Units unlock in sequence — finish at least <b>${UNLOCK_AT}%</b> of a unit to open the next. Videos count only when watched to 90% without skipping.</p>
    <div class="units" id="units"></div></div>`;

  const unitsEl = document.getElementById('units');
  function paintHeader() {
    const p = coursePct(c);
    document.getElementById('chProg').innerHTML = `<span class="big-ring">${ring(p, 92, 9, '#fff')}<b>${p}%</b></span>
      <button class="btn btn-cert light ${p === 100 ? 'unlocked' : ''}" ${p === 100 ? '' : 'disabled'} id="certBtn">${icon(p === 100 ? 'download' : 'lock')} Certificate</button>`;
    document.getElementById('certBtn').onclick = () => downloadCertificate(c);
  }
  function paintUnits() {
    unitsEl.innerHTML = c.units.map((u, ui) => {
      const unlocked = unitUnlocked(c, ui), pct = unitPct(u), isOpen = open.unit === ui && unlocked;
      return `<section class="unit clay ${unlocked ? '' : 'locked'} ${isOpen ? 'open' : ''}">
        <button class="unit-head" data-unit="${ui}" aria-expanded="${isOpen}" ${unlocked ? '' : 'aria-disabled="true"'}>
          <span class="unit-no">${unlocked ? ui + 1 : icon('lock')}</span>
          <span class="unit-title"><small>Unit ${ui + 1}</small><b>${esc(u.title)}</b>${unlocked ? '' : `<em>Complete ${UNLOCK_AT}% of Unit ${ui} to unlock</em>`}</span>
          <span class="unit-meta">${u.topics.length} topics</span>
          <span class="unit-prog">${ring(pct, 40, 4.5, pct >= UNLOCK_AT ? 'var(--green)' : 'var(--saffron)')}<b>${pct}%</b></span>
          <span class="chev">${icon('chevD')}</span>
        </button>
        <div class="unit-body"><div class="unit-inner">${u.topics.map((t, ti) => topicRow(t, `${ui}:${ti}`, unlocked)).join('')}</div></div>
      </section>`;
    }).join('');
  }
  function topicRow(t, key, unlocked) {
    const done = topicDone(t.id), isOpen = open.topic === key;
    return `<div class="topic ${done ? 'done' : ''} ${isOpen ? 'open' : ''}" data-key="${key}">
      <button class="topic-head" data-topic="${key}" aria-expanded="${isOpen}" ${unlocked ? '' : 'disabled'}>
        <span class="t-ico ${t.type}">${icon(t.type === 'video' ? 'video' : 'file')}</span>
        <span class="t-title">${esc(t.title)}</span>
        <span class="t-meta">${t.type === 'video' ? `${fmt(t.duration)} · 90% = ${fmt(Math.ceil(t.duration * 0.9))}` : `${t.pages} pages`}</span>
        <span class="t-state">${done ? `<span class="chip chip-green">${icon('check')} Done</span>` : '<span class="chip">Pending</span>'}</span>
        <span class="chev">${icon('chevD')}</span>
      </button>
      <div class="topic-body"><div class="topic-inner" id="tb-${key.replace(':', '-')}"></div></div>
    </div>`;
  }
  const topicAt = (key) => { const [u, t] = key.split(':').map(Number); return c.units[u].topics[t]; };

  function openTopic(key) {
    destroyPlayer?.(); destroyPlayer = null;
    open.topic = open.topic === key ? null : key;
    unitsEl.querySelectorAll('.topic').forEach((el) => { const on = el.dataset.key === open.topic; el.classList.toggle('open', on); el.querySelector('.topic-head').setAttribute('aria-expanded', on); });
    if (!open.topic) return;
    const t = topicAt(key), body = document.getElementById(`tb-${key.replace(':', '-')}`);
    if (t.type === 'video') destroyPlayer = mountPlayer(body, t, { onComplete: refresh });
    else {
      body.innerHTML = `<div class="material"><div class="mat-doc">${icon('file')}<div><b>${esc(t.title)}</b><small>PDF · ${t.pages} pages · uploaded by ${esc(c.instructor)}</small></div></div>
        <p class="muted">Read through the material, then confirm to record it towards unit completion.</p>
        <div class="row gap"><button class="btn" data-dl>${icon('download')} Download</button><button class="btn btn-primary" data-read ${topicDone(t.id) ? 'disabled' : ''}>${icon('check')} ${topicDone(t.id) ? 'Studied' : 'Mark as studied'}</button></div></div>`;
      body.querySelector('[data-dl]').onclick = () => downloadMaterial(c, t);
      body.querySelector('[data-read]').onclick = (e) => { markTopic(t.id, { done: true }); e.currentTarget.disabled = true; e.currentTarget.innerHTML = `${icon('check')} Studied`; toast(`“${t.title}” marked as studied`, 'success'); refresh(); };
    }
  }
  // Re-render progress without tearing down an open player.
  function refresh() {
    paintHeader();
    c.units.forEach((u, ui) => {
      const sec = unitsEl.children[ui], pct = unitPct(u), unlocked = unitUnlocked(c, ui);
      sec.querySelector('.unit-prog').innerHTML = `${ring(pct, 40, 4.5, pct >= UNLOCK_AT ? 'var(--green)' : 'var(--saffron)')}<b>${pct}%</b>`;
      u.topics.forEach((t, ti) => {
        const row = sec.querySelector(`[data-key="${ui}:${ti}"]`);
        row.classList.toggle('done', topicDone(t.id));
        row.querySelector('.t-state').innerHTML = topicDone(t.id) ? `<span class="chip chip-green">${icon('check')} Done</span>` : '<span class="chip">Pending</span>';
      });
      if (unlocked && sec.classList.contains('locked')) {
        sec.classList.remove('locked');
        sec.querySelector('.unit-no').textContent = ui + 1;
        sec.querySelector('.unit-head').removeAttribute('aria-disabled');
        sec.querySelector('.unit-title em')?.remove();
        sec.querySelectorAll('.topic-head').forEach((b) => b.disabled = false);
        sec.classList.add('just-unlocked');
        toast(`Unit ${ui + 1} unlocked — ${u.title}`, 'success');
      }
    });
    if (coursePct(c) === 100) toast('Course complete! Your certificate is ready.', 'success', 4500);
  }

  unitsEl.addEventListener('click', (e) => {
    const uh = e.target.closest('[data-unit]');
    if (uh) {
      const ui = Number(uh.dataset.unit);
      if (!unitUnlocked(c, ui)) { toast(`Unit ${ui + 1} is locked — reach ${UNLOCK_AT}% in Unit ${ui} first`, 'warn'); return; }
      const wasOpen = open.unit === ui;
      if (open.topic?.startsWith(`${ui}:`)) { destroyPlayer?.(); destroyPlayer = null; open.topic = null; }
      open.unit = wasOpen ? -1 : ui; store.set(`veda.open.${id}`, open.unit);
      unitsEl.querySelectorAll('.unit').forEach((s, i) => { s.classList.toggle('open', i === open.unit); s.querySelector('.unit-head').setAttribute('aria-expanded', i === open.unit); });
      return;
    }
    const th = e.target.closest('[data-topic]');
    if (th && !th.disabled) openTopic(th.dataset.topic);
  });

  paintHeader(); paintUnits();
  return () => destroyPlayer?.();
}

function downloadMaterial(c, t) {
  const text = `${c.title}\n${t.title}\n\nPrepared by ${c.instructor}, Department of ${c.department}.\n\n(This is a placeholder for the faculty-uploaded PDF.)\n`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  a.download = `${t.title.replace(/[^\w]+/g, '_')}.txt`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const certId = (c) => `VA-CERT-2026-${String(Math.abs([...c.id].reduce((h, ch) => h * 31 + ch.charCodeAt(0), 7)) % 10000).padStart(4, '0')}`;

async function downloadCertificate(c, meta = {}) {
  if (!meta.issued && coursePct(c) < 100) { toast('Certificate unlocks at 100% completion', 'warn'); return; }
  await document.fonts.ready;
  const W = 1600, H = 1130, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const bg = g.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#fffaf0'); bg.addColorStop(1, '#f7ead2');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.strokeStyle = '#c99434'; g.lineWidth = 14; g.strokeRect(40, 40, W - 80, H - 80);
  g.lineWidth = 2; g.strokeRect(70, 70, W - 140, H - 140);
  g.globalAlpha = 0.07; g.fillStyle = '#3b2f7a'; g.font = '600 520px Fraunces'; g.textAlign = 'center'; g.fillText('ऐं', W / 2, 760); g.globalAlpha = 1;
  g.fillStyle = '#3b2f7a'; g.font = '700 46px Fraunces'; g.fillText('VEDA ACADEMY', W / 2, 190);
  g.fillStyle = '#9a7a3a'; g.font = '600 22px "Plus Jakarta Sans"'; g.fillText('CERTIFICATE OF COMPLETION', W / 2, 240);
  g.fillStyle = '#5c5270'; g.font = '400 28px "Plus Jakarta Sans"'; g.fillText('This certifies that', W / 2, 360);
  g.fillStyle = '#2a2140'; g.font = '600 84px Fraunces'; g.fillText(student.name, W / 2, 460);
  g.fillStyle = '#5c5270'; g.font = '400 28px "Plus Jakarta Sans"'; g.fillText(`${student.regId} · ${student.department}`, W / 2, 510);
  g.fillText('has successfully completed the course', W / 2, 600);
  g.fillStyle = '#c2571f'; g.font = '600 54px Fraunces'; g.fillText(meta.course || c.title, W / 2, 680);
  g.fillStyle = '#5c5270'; g.font = '400 26px "Plus Jakarta Sans"';
  g.fillText(`with verified, non-skippable study of every unit, under ${meta.instructor || c.instructor}.`, W / 2, 735);
  const date = meta.issued ? new Date(meta.issued) : new Date();
  g.font = '600 24px "Plus Jakarta Sans"'; g.fillStyle = '#2a2140';
  g.fillText(date.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }), 420, 930);
  g.fillText(meta.instructor || c.instructor, W - 420, 930);
  g.font = '400 20px "Plus Jakarta Sans"'; g.fillStyle = '#776b8a';
  g.fillText('Date of issue', 420, 965); g.fillText('Course instructor', W - 420, 965);
  g.fillText(`Certificate ID ${meta.id || certId(c)}`, W / 2, 1030);
  g.beginPath(); g.arc(W / 2, 920, 62, 0, Math.PI * 2); g.fillStyle = '#d9a441'; g.fill();
  g.fillStyle = '#fff8ec'; g.font = '700 26px Fraunces'; g.fillText('VERIFIED', W / 2, 930);
  cv.toBlob((blob) => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = `Veda_Certificate_${(meta.course || c.title).replace(/[^\w]+/g, '_')}.png`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('Certificate downloaded', 'success');
  });
}

// ---------------- Section 2: Achievements ----------------
function flameBadge(size = 120) {
  return `<svg class="flame-badge" width="${size}" height="${size}" viewBox="0 0 120 120" aria-hidden="true"><defs>
    <radialGradient id="fb-base" cx="40%" cy="30%" r="75%"><stop offset="0" stop-color="#ffe2b8"/><stop offset="1" stop-color="#f5a35b"/></radialGradient>
    <radialGradient id="fb-out" cx="40%" cy="35%" r="80%"><stop offset="0" stop-color="#ffb35c"/><stop offset=".6" stop-color="#f26a3d"/><stop offset="1" stop-color="#c23b2a"/></radialGradient>
    <radialGradient id="fb-in" cx="45%" cy="40%" r="70%"><stop offset="0" stop-color="#fff6c8"/><stop offset="1" stop-color="#ffc93c"/></radialGradient>
    <filter id="fb-sh" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="6" stdDeviation="5" flood-color="#b4502a" flood-opacity=".35"/></filter></defs>
    <circle cx="60" cy="64" r="48" fill="url(#fb-base)" filter="url(#fb-sh)"/>
    <ellipse cx="46" cy="40" rx="20" ry="10" fill="#fff" opacity=".45"/>
    <g filter="url(#fb-sh)"><path class="fl-out" d="M60 100c-17 0-28-11-28-26 0-15 10-22 14-34 2 8 6 11 9 12-1-13 5-25 16-32-2 12 4 20 10 28 6 8 7 14 7 22 0 17-11 30-28 30Z" fill="url(#fb-out)"/>
    <path class="fl-in" d="M60 98c-9 0-15-6-15-14 0-8 6-12 9-19 1 5 4 7 6 7 0-7 3-12 8-16-1 7 2 11 5 16 2 4 3 7 3 12 0 8-7 14-16 14Z" fill="url(#fb-in)"/>
    <ellipse cx="52" cy="62" rx="5" ry="10" fill="#fff" opacity=".5" transform="rotate(20 52 62)"/></g></svg>`;
}

function achievements() {
  const pctXP = (xp.current / xp.next) * 100;
  const days = activityYear();
  const anon = store.get('veda.anon', false);
  const p = personal();
  const certs = [
    ...courses.filter((c) => coursePct(c) === 100).map((c) => ({ id: certId(c), course: c.title, instructor: c.instructor, issued: new Date().toISOString().slice(0, 10), cid: c.id })),
    ...pastCertificates,
  ];
  const week = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  const today = new Date().getDay();

  main.innerHTML = `<div class="page">
    <header class="page-head"><div><span class="eyebrow">Section 2</span><h1 class="display">Achievements &amp; Rewards</h1><p class="muted">Every verified watch, login and test you complete is counted here.</p></div></header>

    <div class="ach-top">
      <section class="clay streak-card">
        <div class="flame-wrap">${flameBadge(132)}</div>
        <div class="streak-info">
          <span class="eyebrow">Daily learning streak</span>
          <div class="streak-num"><b>${streak.days}</b><span>days</span></div>
          <span class="chip chip-amber big">${icon('zap')} ${streak.multiplier}x XP multiplier active</span>
          <div class="week-dots">${week.map((d, i) => `<span class="${i <= today ? 'lit' : ''} ${i === today ? 'today' : ''}">${d}</span>`).join('')}</div>
          <small class="muted">Best: ${streak.best} days · Keep it alive by watching one video to 90% today.</small>
        </div>
      </section>
      <section class="clay xp-card">
        <div class="xp-head"><span class="lvl-orb"><small>LEVEL</small><b>${xp.level}</b></span>
          <div><span class="eyebrow">Academic XP &amp; tier</span><h3 class="display">${xp.tier}</h3><p class="muted"><b class="ink">${xp.current.toLocaleString()}</b> / ${xp.next.toLocaleString()} XP · ${xp.next - xp.current} XP to Level ${xp.level + 1}</p></div></div>
        <div class="xp-bar" role="progressbar" aria-valuenow="${xp.current}" aria-valuemax="${xp.next}"><span style="width:${pctXP}%"></span><i style="left:${pctXP}%"></i></div>
        <div class="xp-break"><span><i style="background:var(--violet)"></i>Videos 2,140</span><span><i style="background:var(--saffron)"></i>Tests 1,560</span><span><i style="background:var(--green)"></i>Logins 730</span><span><i style="background:var(--lotus)"></i>Badges 420</span></div>
      </section>
    </div>

    <section class="clay pad heat-card">
      <div class="heat-head"><div><h3>Academic activity</h3><p class="muted" id="heatSummary"></p></div>
        <div class="seg" id="heatMetric">${[['all', 'All activity'], ['login', 'Logins'], ['video', 'Video ≥90%'], ['tests', 'Tests']].map(([k, l], i) => `<button data-m="${k}" class="${i ? '' : 'on'}">${l}</button>`).join('')}</div></div>
      <div class="heat-scroll"><div class="heatmap" id="heatmap"></div></div>
      <div class="heat-legend"><span>Less</span>${[0, 1, 2, 3, 4].map((l) => `<i class="l${l}"></i>`).join('')}<span>More</span></div>
    </section>

    <div class="ach-grid">
      <section class="clay pad">
        <h3>Badges</h3>
        <div class="badges">${badges.map((b) => `<div class="badge ${b.earned ? '' : 'locked'}" data-tip="<b>${esc(b.name)}</b><br>${esc(b.desc)}${b.earned ? '' : '<br><i>Locked</i>'}"><span class="badge-orb" style="--t:${b.tone}">${icon(b.earned ? b.icon : 'lock')}</span><b>${esc(b.name)}</b></div>`).join('')}</div>
      </section>
      <section class="clay pad">
        <div class="lb-head"><h3>Section leaderboard <small class="muted">${student.section}</small></h3>
          <label class="switch"><input type="checkbox" id="anon" ${anon ? 'checked' : ''}/><span></span>${icon('eyeOff')} Anonymous mode</label></div>
        <ol class="leaderboard" id="lb"></ol>
      </section>
    </div>

    <section class="clay pad">
      <h3>Verified certificates vault</h3>
      <div class="certs">${certs.map((ct) => `<div class="cert">
        <div class="cert-seal">${icon('award')}</div>
        <div class="cert-info"><b>${esc(ct.course)}</b><small>${esc(ct.instructor)} · Issued ${new Date(ct.issued).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</small><small class="mono">${ct.id} <span class="verified">${icon('check')} Verified</span></small></div>
        <div class="cert-actions"><button class="btn btn-sm" data-dl="${ct.id}">${icon('download')}</button>
        <a class="btn btn-sm btn-linkedin" target="_blank" rel="noopener" href="${linkedInUrl(ct)}">${icon('linkedin')} Share</a></div></div>`).join('')}</div>
    </section>
  </div>`;

  // Heatmap
  const metric = { all: (d) => d.login + (d.videoMin >= 30) + (d.videoMin >= 60) + d.tests * 1.5, login: (d) => d.login * 2, video: (d) => d.videoMin / 20, tests: (d) => d.tests * 2.5 };
  const level = (v) => (v <= 0 ? 0 : v < 1.5 ? 1 : v < 2.5 ? 2 : v < 3.5 ? 3 : 4);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function paintHeat(m) {
    const cols = Math.ceil(days.length / 7);
    let monthRow = '', lastM = -1;
    for (let w = 0; w < cols; w++) { const d = days[w * 7].date; const mm = d.getMonth(); monthRow += `<span>${mm !== lastM && d.getDate() <= 7 ? months[mm] : ''}</span>`; if (d.getDate() <= 7) lastM = mm; }
    document.getElementById('heatmap').innerHTML = `<div class="hm-months" style="--cols:${cols}">${monthRow}</div>
      <div class="hm-days"><span></span><span>Mon</span><span></span><span>Wed</span><span></span><span>Fri</span><span></span></div>
      <div class="hm-grid" style="--cols:${cols}">${days.map((d) => `<i class="l${level(metric[m](d))}" data-tip="<b>${d.date.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</b><br>${d.login ? 'Logged in' : 'No login'} · ${d.videoMin} min verified video · ${d.tests} test${d.tests === 1 ? '' : 's'}"></i>`).join('')}</div>`;
    const active = days.filter((d) => d.login).length, vid = days.reduce((s, d) => s + d.videoMin, 0), tc = days.reduce((s, d) => s + d.tests, 0);
    document.getElementById('heatSummary').textContent = `${active} active days · ${Math.round(vid / 60)} h verified video · ${tc} tests submitted in the last 52 weeks`;
  }
  paintHeat('all');
  document.getElementById('heatMetric').onclick = (e) => { const b = e.target.closest('[data-m]'); if (!b) return; main.querySelectorAll('#heatMetric button').forEach((x) => x.classList.toggle('on', x === b)); paintHeat(b.dataset.m); };

  // Leaderboard
  function paintLB() {
    const isAnon = document.getElementById('anon').checked;
    document.getElementById('lb').innerHTML = leaderboard.map((r, i) => {
      const hidden = r.me ? isAnon : r.anon;
      const name = hidden ? `Anonymous Scholar #${(i * 37 + 11) % 90 + 10}` : r.name;
      return `<li class="${r.me ? 'me' : ''} ${hidden ? 'anon' : ''}"><span class="rank r${i + 1}">${i + 1}</span>
        <span class="lb-av">${r.me ? avatarSVG(p.avatar) : hidden ? icon('eyeOff') : esc(r.name.split(' ').map((x) => x[0]).join(''))}</span>
        <span class="lb-name">${esc(name)}${r.me ? ' <small>(you)</small>' : ''}</span><span class="lb-xp mono">${r.xp.toLocaleString()} XP</span></li>`;
    }).join('');
  }
  paintLB();
  document.getElementById('anon').onchange = (e) => { store.set('veda.anon', e.target.checked); paintLB(); toast(e.target.checked ? 'Anonymous mode on — classmates see you as an anonymous scholar' : 'Anonymous mode off'); };

  main.querySelector('.certs').onclick = (e) => {
    const b = e.target.closest('[data-dl]'); if (!b) return;
    const ct = certs.find((x) => x.id === b.dataset.dl);
    downloadCertificate(courses.find((c) => c.id === ct.cid) || {}, ct);
  };
}
function linkedInUrl(ct) {
  const d = new Date(ct.issued);
  const q = new URLSearchParams({ startTask: 'CERTIFICATION_NAME', name: ct.course, organizationName: 'Veda Academy', issueYear: d.getFullYear(), issueMonth: d.getMonth() + 1, certId: ct.id, certUrl: `https://verify.veda.edu/${ct.id}` });
  return `https://www.linkedin.com/profile/add?${q}`;
}

// ---------------- Section 3: Personal Information ----------------
function profile() {
  const p = personal();
  const prefs = { sms: true, email: true, threshold: 78, ...store.get('veda.alerts', {}) };
  const locked = [['Registration ID', student.regId], ['Department', student.department], ['Section', student.section], ['Faculty Advisor', student.advisor], ['Programme', student.programme], ['Batch', student.batch]];
  const field = (id, label, type, val, ic, extra = '') => `<label class="field"><span>${label}</span><div class="input-wrap">${icon(ic)}<input id="${id}" name="${id}" type="${type}" value="${esc(val)}" ${extra}/></div><small class="err" data-err="${id}"></small></label>`;

  main.innerHTML = `<div class="page">
    <header class="page-head"><div><span class="eyebrow">Section 3</span><h1 class="display">Personal Information</h1></div></header>
    <section class="clay profile-hero">
      <span class="ph-av" id="phAv">${avatarSVG(p.avatar)}</span>
      <div><h2 class="display">${esc(student.name)}</h2><p class="muted">${student.regId} · ${esc(student.department)} · ${student.section}</p></div>
      <span class="badge-safe big">${icon('shield')} Attendance ${student.attendance}% · Safe</span>
    </section>

    <div class="profile-grid">
      <section class="clay pad records">
        <div class="sec-title"><h3>${icon('lock')} Institutional university records</h3><span class="chip">Read-only</span></div>
        <p class="muted small">Maintained by the Registrar's office. Contact the academic section to request corrections.</p>
        <dl class="locked-list">${locked.map(([k, val]) => `<div><dt>${k}</dt><dd>${esc(val)}</dd><span class="lk" aria-label="Locked">${icon('lock')}</span></div>`).join('')}</dl>
      </section>

      <form class="clay pad personal" id="personalForm" novalidate>
        <div class="sec-title"><h3>${icon('user')} Personal details</h3><span class="chip chip-green" id="dirty">Saved</span></div>
        <div class="form-grid">
          ${field('email', 'Email', 'email', p.email, 'mail', 'autocomplete="email" required')}
          ${field('phone', 'Phone', 'tel', p.phone, 'phone', 'inputmode="numeric" maxlength="10" required')}
          ${field('emergencyName', 'Emergency contact name', 'text', p.emergencyName, 'user', 'required')}
          ${field('emergencyPhone', 'Emergency contact phone', 'tel', p.emergencyPhone, 'phone', 'inputmode="numeric" maxlength="10" required')}
          ${field('guardianPhone', 'Guardian mobile', 'tel', p.guardianPhone, 'phone', 'inputmode="numeric" maxlength="10" required')}
          <label class="field span2"><span>Bio <small class="muted" id="bioCount"></small></span><textarea id="bio" name="bio" rows="3" maxlength="240">${esc(p.bio)}</textarea></label>
        </div>
        <div class="row gap end"><button type="button" class="btn" id="resetForm">Discard</button><button class="btn btn-primary" type="submit">${icon('save')} Save changes</button></div>
      </form>
    </div>

    <section class="clay pad">
      <div class="sec-title"><h3>${icon('sparkles')} Choose your clay avatar</h3></div>
      <div class="avatars" role="radiogroup" aria-label="Avatar">${AVATARS.map((a) => `<label class="av-card ${p.avatar === a ? 'on' : ''}"><input type="radio" name="avatar" value="${a}" ${p.avatar === a ? 'checked' : ''}/>${avatarSVG(a)}<b>${a[0].toUpperCase() + a.slice(1)}</b></label>`).join('')}</div>
    </section>

    <section class="clay pad alerts">
      <div class="sec-title"><h3>${icon('bell')} Attendance alert preferences</h3></div>
      <div class="alert-grid">
        <div class="toggles">
          <label class="switch"><input type="checkbox" id="smsAlert" ${prefs.sms ? 'checked' : ''}/><span></span>${icon('phone')} SMS warnings to ${esc(p.phone.replace(/^(\d{2})\d{6}/, '$1••••••'))}</label>
          <label class="switch"><input type="checkbox" id="emailAlert" ${prefs.email ? 'checked' : ''}/><span></span>${icon('mail')} Email warnings to ${esc(p.email)}</label>
          <label class="field"><span>Warn me when attendance falls below <b id="thVal">${prefs.threshold}%</b></span><input type="range" id="threshold" min="76" max="90" step="1" value="${prefs.threshold}"/></label>
        </div>
        <div class="att-viz">
          <div class="att-track"><span class="att-fill" style="width:${student.attendance}%"></span><i class="att-min" style="left:75%"><em>75% minimum</em></i><i class="att-warn" id="attWarn" style="left:${prefs.threshold}%"><em>Alert at ${prefs.threshold}%</em></i></div>
          <p class="muted small" id="attMsg"></p>
        </div>
      </div>
    </section>
  </div>`;

  const form = document.getElementById('personalForm');
  const dirty = document.getElementById('dirty');
  const bio = document.getElementById('bio');
  const countBio = () => (document.getElementById('bioCount').textContent = `${bio.value.length}/240`);
  countBio();
  const rules = {
    email: (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) || 'Enter a valid email address',
    phone: (v) => /^[6-9]\d{9}$/.test(v) || 'Enter a 10-digit Indian mobile number',
    emergencyName: (v) => v.trim().length >= 2 || 'Enter a contact name',
    emergencyPhone: (v) => /^[6-9]\d{9}$/.test(v) || 'Enter a 10-digit mobile number',
    guardianPhone: (v) => /^[6-9]\d{9}$/.test(v) || 'Enter a 10-digit mobile number',
  };
  const validate = () => {
    let ok = true;
    for (const [k, fn] of Object.entries(rules)) {
      const res = fn(form[k].value); const msg = res === true ? '' : res;
      form.querySelector(`[data-err="${k}"]`).textContent = msg;
      form[k].closest('.input-wrap').classList.toggle('invalid', !!msg);
      if (msg) ok = false;
    }
    return ok;
  };
  form.addEventListener('input', (e) => {
    if (e.target.type === 'tel') e.target.value = e.target.value.replace(/\D/g, '');
    dirty.textContent = 'Unsaved changes'; dirty.className = 'chip chip-amber'; countBio();
  });
  form.onsubmit = (e) => {
    e.preventDefault();
    if (!validate()) { toast('Please fix the highlighted fields', 'warn'); return; }
    const data = { ...store.get('veda.personal', {}) };
    ['email', 'phone', 'emergencyName', 'emergencyPhone', 'guardianPhone', 'bio'].forEach((k) => (data[k] = form[k].value.trim()));
    store.set('veda.personal', data);
    dirty.textContent = 'Saved'; dirty.className = 'chip chip-green';
    toast('Personal details saved', 'success'); paintSidebarFooter();
  };
  document.getElementById('resetForm').onclick = () => profile();

  main.querySelector('.avatars').onchange = (e) => {
    const a = e.target.value;
    store.set('veda.personal', { ...store.get('veda.personal', {}), avatar: a });
    main.querySelectorAll('.av-card').forEach((c) => c.classList.toggle('on', c.querySelector('input').value === a));
    document.getElementById('phAv').innerHTML = avatarSVG(a);
    paintSidebarFooter(); toast(`Avatar set to ${a[0].toUpperCase() + a.slice(1)}`, 'success');
  };

  const th = document.getElementById('threshold');
  const paintAlerts = () => {
    const v = Number(th.value);
    document.getElementById('thVal').textContent = `${v}%`;
    const w = document.getElementById('attWarn'); w.style.left = `${v}%`; w.querySelector('em').textContent = `Alert at ${v}%`;
    const ch = [document.getElementById('smsAlert').checked && 'SMS', document.getElementById('emailAlert').checked && 'email'].filter(Boolean);
    document.getElementById('attMsg').textContent = ch.length
      ? `You're at ${student.attendance}%. We'll send ${ch.join(' and ')} warnings if you drop below ${v}% — ${(student.attendance - v).toFixed(1)} points of headroom.`
      : 'All attendance warnings are off. You will still see the badge in the sidebar.';
  };
  const saveAlerts = () => store.set('veda.alerts', { sms: document.getElementById('smsAlert').checked, email: document.getElementById('emailAlert').checked, threshold: Number(th.value) });
  main.querySelector('.alerts').addEventListener('input', () => { paintAlerts(); saveAlerts(); });
  paintAlerts();
}

// ---------------- Section 4: Tests ----------------
function testsView() {
  const statusChip = { live: '<span class="chip chip-red pulse">● Live now</span>', upcoming: '<span class="chip">Upcoming</span>', completed: '<span class="chip chip-green">Completed</span>' };
  const rows = tests.map((t) => {
    const res = store.get(`veda.result.${t.id}`, null);
    const attempt = store.get(`veda.exam.${t.id}`, null);
    const status = res ? 'completed' : t.status;
    const score = res ? `${res.score}/${res.of}` : t.score != null ? `${t.score}/${t.marks}` : null;
    let cta = '';
    if (status === 'live') cta = `<a class="btn btn-primary" href="#/exam/${t.id}">${icon('shield')} ${attempt ? 'Resume exam' : 'Begin proctored exam'}</a>`;
    else if (status === 'upcoming') cta = `<button class="btn" disabled>${icon('clock')} Not open yet</button>`;
    else cta = `<span class="score">${score}</span>`;
    return `<article class="test-card clay ${status}">
      <div class="tc-top">${statusChip[status]}<span class="muted small">${res ? 'Submitted just now' : esc(t.window)}</span></div>
      <h3>${esc(t.title)}</h3><p class="muted">${esc(t.course)}</p>
      <div class="tc-meta"><span>${icon('clock')} ${fmt(t.durationSec)}</span><span>${icon('target')} ${t.marks} marks</span>${t.minSubmitSec ? `<span>${icon('lock')} Submit after ${fmt(t.minSubmitSec)}</span>` : ''}</div>
      <div class="tc-cta">${cta}</div></article>`;
  }).join('');
  const custom = store.get('veda.bank.t1', null);

  main.innerHTML = `<div class="page">
    <header class="page-head"><div><span class="eyebrow">Section 4</span><h1 class="display">Tests &amp; Quizzes</h1><p class="muted">Proctored examination suite — webcam presence checks, randomized papers and auto-save.</p></div></header>
    <div class="test-grid">${rows}</div>

    <details class="clay pad faculty">
      <summary>${icon('upload')} <b>Faculty tools</b> — upload a question bank from Excel</summary>
      <p class="muted">Columns: <span class="mono">Question | Option A | Option B | Option C | Option D | Answer (A–D)</span>. The first row is treated as a header. Each student receives the questions and options in a different order.</p>
      <div class="drop" id="drop" tabindex="0">${icon('upload')}<b>Drop .xlsx / .csv here</b><span>or click to browse</span><input type="file" id="bankFile" accept=".xlsx,.xls,.csv" hidden/></div>
      <div class="row gap"><button class="btn btn-sm" id="tpl">${icon('download')} Download template</button>${custom ? `<span class="chip chip-green">${custom.length} uploaded questions active for DSA Mid-Term</span><button class="btn btn-sm" id="resetBank">Restore default bank</button>` : '<span class="chip">Using default bank (15 questions)</span>'}</div>
      <div id="bankPreview"></div>
    </details>
  </div>`;

  const drop = document.getElementById('drop'), file = document.getElementById('bankFile');
  drop.onclick = () => file.click();
  drop.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') file.click(); };
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files[0]) parseBank(e.dataTransfer.files[0]); };
  file.onchange = () => file.files[0] && parseBank(file.files[0]);
  document.getElementById('tpl').onclick = () => {
    const csv = 'Question,Option A,Option B,Option C,Option D,Answer\n"Which structure is LIFO?",Stack,Queue,Heap,Graph,A\n';
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'question_bank_template.csv'; a.click();
  };
  document.getElementById('resetBank')?.addEventListener('click', () => { localStorage.removeItem('veda.bank.t1'); localStorage.removeItem('veda.exam.t1'); toast('Default bank restored'); testsView(); });
}

let xlsxLoading;
function loadXLSX() {
  xlsxLoading ||= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
    s.onload = () => res(window.XLSX); s.onerror = rej; document.head.appendChild(s);
  });
  return xlsxLoading;
}
async function parseBank(f) {
  const out = document.getElementById('bankPreview');
  out.innerHTML = '<p class="muted">Parsing…</p>';
  try {
    const XLSX = await loadXLSX();
    const wb = XLSX.read(await f.arrayBuffer());
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, blankrows: false }).slice(1)
      .map((r) => r.slice(0, 6).map((x) => String(x ?? '').trim()))
      .filter((r) => r[0] && r[1] && r[2] && /^[A-F]$/i.test(r[5] || ''));
    if (!rows.length) { out.innerHTML = '<p class="err">No valid rows found. Check the column order against the template.</p>'; return; }
    out.innerHTML = `<div class="bank-prev"><p><b>${rows.length}</b> valid questions in <span class="mono">${esc(f.name)}</span></p>
      <ol>${rows.slice(0, 5).map((r) => `<li>${esc(r[0])} <small class="muted">— answer ${esc(r[5].toUpperCase())}</small></li>`).join('')}${rows.length > 5 ? '<li class="muted">…</li>' : ''}</ol>
      <button class="btn btn-primary btn-sm" id="useBank">Publish to DSA Mid-Term</button></div>`;
    document.getElementById('useBank').onclick = () => {
      store.set('veda.bank.t1', rows); localStorage.removeItem('veda.exam.t1');
      toast(`${rows.length} questions published`, 'success'); testsView();
    };
  } catch {
    out.innerHTML = '<p class="err">Could not read that file (or the spreadsheet library failed to load).</p>';
  }
}

function exam(id) {
  return renderExam(main, id, { onExit: () => {} });
}

// ---------------- Boot ----------------
initSidebar();
initTooltips();
addEventListener('hashchange', router);
router();
