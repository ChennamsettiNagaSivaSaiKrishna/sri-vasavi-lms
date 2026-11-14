import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Backdrop from '../components/Backdrop.jsx';
import ThemeSwitcher from '../components/ThemeSwitcher.jsx';
import { useTheme } from '../context/ThemeContext.jsx';
import '../styles/landing.css';

const BRANCHES = [
  ['CSE', 'Computer Science & Engineering', 'Algorithms, systems, software engineering and cloud.', 'code', 'door'],
  ['IT', 'Information Technology', 'Networks, web platforms, security and enterprise IT.', 'monitor', 'left'],
  ['ECE', 'Electronics & Communication', 'VLSI, embedded systems, signals and communication.', 'cpu', 'lamp'],
  ['EEE', 'Electrical & Electronics', 'Power systems, machines, control and renewables.', 'zap', 'dome'],
  ['MECH', 'Mechanical Engineering', 'Design, thermal engineering, manufacturing and robotics.', 'cog', 'stairs'],
  ['CIVIL', 'Civil Engineering', 'Structures, geotechnics, surveying and sustainable design.', 'building', 'palm'],
  ['AIML', 'Artificial Intelligence & ML', 'Machine learning, deep learning and applied AI.', 'network', 'statue'],
  ['DS', 'Data Science', 'Statistics, big data, analytics and decision systems.', 'database', 'flow'],
];
const FEATURES = [
  ['video', 'Verified video learning', 'Mandatory watch thresholds, a seek guard that snaps back on skipping, auto-pause on tab switch and timestamped notes.'],
  ['shield', 'Proctored examinations', 'Randomised papers per student, a locked submit timer, camera presence checks and a tab-switch violation counter.'],
  ['clock', 'Automatic attendance', 'Presence is recorded from signed-in time, with the minimum minutes set by the administration. No manual registers.'],
  ['layers', 'Sequential unit unlocking', 'The next unit opens only when the current one reaches the completion threshold, so every concept is covered in order.'],
  ['target', 'Analytics for leadership', 'College-wide and department-wise progress, daily logins, attendance and quiz performance in one dashboard.'],
  ['award', 'Verified certificates', 'Students earn a certificate on completing a course and can share it to LinkedIn in one click.'],
];
const PORTALS = {
  Student: ['Courses, units and a non-skippable video player', 'Achievements, streaks and a section leaderboard', 'Proctored tests and quizzes with a live question navigator', 'Personal profile and attendance alerts'],
  Faculty: ['Add videos, notes, PDFs and assignments to assigned subjects', 'Author quizzes and upload question banks from Excel', 'Review proctoring photos and download reports', 'Message students of their sections'],
  HOD: ['Manage students and faculty of assigned departments', 'Filter by roll number, section, year, attendance and marks', 'Assign subjects to faculty and message groups', 'Department analytics and documents'],
  Principal: ['Monitor every department from one dashboard', 'Create and edit HODs, faculty and students', 'Share memos, circulars and directives with attachments', 'Direct messaging to faculty and student cohorts'],
  Management: ['College-wide progress and daily login analytics', 'Message the Principal, HODs, faculty and students', 'Publish notices for events and academic circulars', 'Department-by-department comparison'],
  Admin: ['Provision users individually or in bulk from Excel / CSV', 'Control global thresholds and attendance rules', 'Design dashboards and tabs with the no-code builder', 'Manage roles, backups and proctoring storage'],
};

function BrandMark() {
  return (
    <svg viewBox="0 0 40 40" className="h-9 w-9" aria-hidden="true"><defs><radialGradient id="lbm" cx="35%" cy="30%"><stop offset="0" stopColor="#ffd58a" /><stop offset="1" stopColor="#e08a2e" /></radialGradient></defs>
      <circle cx="20" cy="20" r="18" fill="url(#lbm)" /><path d="M20 9c3 4 3 9 0 13-3-4-3-9 0-13Zm-9 7c4 1 7 4 8 8-4 0-7-3-8-8Zm18 0c-1 5-4 8-8 8 1-4 4-7 8-8ZM11 27h18" fill="#fff8ec" stroke="#fff8ec" strokeWidth="1.6" strokeLinecap="round" /></svg>
  );
}

// ---------------------------------------------------------------------------------------------------------------------------
// Hero: the college photograph split into depth layers (sky, campus, side palms, foreground, branch).
// The mouse shifts each layer by a different amount (deep layers) and scrolling walks the camera in towards the library door.
// The walk-in stops early (ZOOM) so the photo never gets stretched past its resolution, then the photo darkens behind the welcome card.
// "SRI VASAVI" sits behind the whole building layer (dome, roofs, walls) and rises from behind it as soon as the page is scrolled; the dome covers the middle letters.
// Both are eased every frame so they blend smoothly. Phones and reduced-motion get the still frame (scroll only / no motion).
// ---------------------------------------------------------------------------------------------------------------------------
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// [mouse shift in px at full deflection, scale gained by the end of the walk-in, zoom origin]
// The zoom is kept modest on purpose: the photo is 2560-3840 px wide, so a 3-4x walk-in turned it into a blurry, blocky smear on large screens.
const ZOOM = 0.3; // share of each layer's walk-in zoom that is kept; more than this and the photo starts to look blocky on large screens
const DIM = 0.5, DIM_NIGHT = 0.34; // how dark the photo gets behind the welcome card (0-1); the night photo is already dark, so it needs less
const LAYERS = { sky: [8, 0.2, '50% 40%'], sun: [14, 0.25, '50% 40%'], campus: [26, 0.45, '50% 54%'], sides: [50, 0.75, '50% 54%'], fg: [78, 1.0, '50% 54%'], branch: [104, 1.3, '50% 54%'] };
const IMG = (k) => ({ src: `/assets/campus/${k}-2560.webp`, srcSet: `/assets/campus/${k}-1600.webp 1600w, /assets/campus/${k}-2560.webp 2560w, /assets/campus/${k}-3840.webp 3840w`, sizes: '100vw' });
const WORD = 'SRI VASAVI';
const IMG_RATIO = 16 / 9, RIDGE = 0.274, PORTICO = 0.256; // where the two side wings' roofs and the central roof start, as fractions of the photo's height (measured on the cut-out layer; the dome rises above)
const RISE = 0.3; // the word finishes rising after this share of the hero's scroll
const easeOut = (t) => 1 - (1 - t) ** 3;
const MOTES = Array.from({ length: 20 }, (_, i) => ({ l: (i * 47) % 100, t: (i * 29 + 12) % 88, d: 0.4 + (i % 5) * 0.28, s: 3 + (i % 3), a: -(i % 7) }));

function HeroTour({ dark, onExplore }) {
  const root = useRef(null);
  const [ready, setReady] = useState(false);
  // show the sky only once the campus layer is decoded, so there is never a frame of bare sky
  const markReady = (img) => (img.decode ? img.decode() : Promise.resolve()).catch(() => {}).then(() => setReady(true));
  useEffect(() => {
    const el = root.current;
    if (!el) return undefined;
    const q = (s) => el.querySelector(s);
    const stick = q('.ht-stick'), word = q('.ht-word'), wordIn = q('.ht-word-in'), letters = [...wordIn.querySelectorAll('span:not(.sp)')], welcome = q('.ht-welcome'), cue = q('.ht-cue'), scrim = q('.ht-scrim'), prog = q('.ht-prog i'), hint = q('.ht-hint');
    const layers = Object.fromEntries(Object.keys(LAYERS).map((k) => [k, q(`[data-l=${k}]`)]));
    const motes = [...el.querySelectorAll('[data-dp]')];
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
    const lite = matchMedia('(pointer: coarse), (max-width: 767px)').matches; // phones and touch screens: no pointer parallax, still sky and sun, no dust drift (see landing.css)
    const T = { mx: 0, my: 0, p: 0 }, C = { mx: 0, my: 0, p: 0 };
    let hide = 0, heroTop = 0, heroH = 1, stickH = 1; // the hero's place on the page is measured once, so scrolling never has to ask the layout for it // how far below its resting place the word waits, fully inside the building

    // Lay the word exactly over the photo (object-fit: cover) so image coordinates mean the same thing, and size it to the sky that is on screen.
    // Wide screens crop the photo top and bottom; the focal point moves up just enough to keep a band of sky above the roof for the word.
    const ruler = document.createElement('canvas').getContext('2d'); // measures the lettering's real shapes
    const measure = () => {
      const vw = stick.clientWidth, vh = stick.clientHeight, narrow = vw <= 767;
      const w = Math.max(vw, vh * IMG_RATIO), h = w / IMG_RATIO, navBottom = 84;
      let pos = narrow ? 0.74 : 0.8;
      if (!narrow && h > vh) pos = clamp((navBottom + vh * 0.3 - h * RIDGE) / (vh - h), 0, 0.8);
      const left = (vw - w) / 2, top = (vh - h) * pos;
      for (const k of ['campus', 'sides', 'fg', 'branch']) layers[k].style.objectPosition = `50% ${(pos * 100).toFixed(1)}%`;
      // The word fills a box: its capitals start just under the top bar and their feet rest on the roof line (the wings and the portico cover the bottom edge,
      // the dome covers the middle), and it spans about three quarters of a wide screen and nearly the whole width of a phone. The size comes from the REAL letter shapes
      // of the loaded font (cap height, ascent), so the capitals touch the box edges exactly; the word is squeezed or stretched sideways a little to hit the box width.
      wordIn.style.fontSize = '100px'; wordIn.style.transform = 'translateX(-50%)';
      ruler.font = `700 100px ${getComputedStyle(wordIn).fontFamily}`;
      const m = ruler.measureText(WORD), cap = (m.actualBoundingBoxAscent || 70) / 100, asc = (m.fontBoundingBoxAscent || 95) / 100, desc = (m.fontBoundingBoxDescent || 25) / 100;
      const em = Math.max(1, wordIn.offsetWidth / 100); // width of the word in ems
      // wide screens show the wings, so the feet rest on their roofs; a narrow crop (phones, portrait tablets) shows only the central roof, so they rest on that one
      const baseline = top + h * (vw / w < 0.6 ? PORTICO : RIDGE) + h * 0.006; // feet a hair behind the roof
      const t = clamp((vw - 375) / (1400 - 375), 0, 1); // 0 on a small phone .. 1 on a laptop and wider: everything below changes smoothly with the screen width
      const across = vw * (0.94 - 0.22 * t), minSqueeze = 0.34 + 0.46 * t, maxStretch = 1.35; // narrow screens squeeze the letters more, so they can still stand tall up to the top bar
      const fs = clamp(Math.min((baseline - navBottom - 8) / cap, across / (em * minSqueeze), h * 0.3), 30, 380);
      const squeeze = clamp(across / (em * fs), minSqueeze, maxStretch);
      hide = fs * 1.1 + h * 0.06;
      Object.assign(word.style, { left: 0, width: `${vw}px`, height: `${vh}px`, transformOrigin: `50% ${0.54 * vh}px` }); // the word is centred, so a box as wide as the screen (not the whole photo) places it identically and needs a third of the graphics memory on a phone
      wordIn.style.fontSize = `${fs}px`; wordIn.style.top = `${baseline - fs * (0.5 + (asc - desc) / 2)}px`; wordIn.style.transform = `translateX(-50%) scaleX(${squeeze.toFixed(3)})`; // line-height is 1em: the baseline sits half a leading plus the ascent below the top
    };
    const place = () => { heroTop = el.getBoundingClientRect().top + scrollY; heroH = el.offsetHeight; stickH = stick.clientHeight; };
    place(); measure();
    const ro = new ResizeObserver(() => { place(); measure(); }); ro.observe(stick);
    document.fonts?.ready.then(measure); // the word's width depends on the display font
    let raf = 0, last = 0, visible = true, drawn = false, shade = ''; // drawn: the settled frame is on screen, so an idle page costs nothing

    const readScroll = () => { T.p = reduce ? 0 : clamp((scrollY - heroTop) / Math.max(1, heroH - stickH), 0, 1); }; // the stage height is fixed (lvh); innerHeight changes as the address bar slides away
    const onMove = (e) => { if (!fine || reduce || e.pointerType !== 'mouse') return; const r = stick.getBoundingClientRect(); T.mx = (e.clientX - r.left) / r.width - 0.5; T.my = (e.clientY - r.top) / r.height - 0.5; };
    const onLeave = () => { T.mx = 0; T.my = 0; };

    function frame(now) {
      raf = requestAnimationFrame(frame);
      if (!visible) return;
      const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now;
      readScroll();
      const km = 1 - Math.exp(-7 * dt), kp = 1 - Math.exp(-9 * dt);
      C.mx += (T.mx - C.mx) * km; C.my += (T.my - C.my) * km; C.p += (T.p - C.p) * kp;
      if (el.dataset.dark !== shade) { shade = el.dataset.dark; drawn = false; }
      if (Math.abs(T.p - C.p) < 5e-4 && Math.abs(T.mx - C.mx) < 5e-4 && Math.abs(T.my - C.my) < 5e-4) { C.p = T.p; C.mx = T.mx; C.my = T.my; if (drawn) return; drawn = true; } else drawn = false;
      const p = C.p, e = p * p * (3 - 2 * p), gone = 1 - clamp((p - 0.42) * 3.2, 0, 1); // the word leaves as the camera walks in
      for (const [n, [amp, zoom, org]] of Object.entries(LAYERS)) {
        const a = amp * (1 - e * 0.55); // the mouse effect eases off a little as the camera walks in
        if (lite && (n === 'sky' || n === 'sun')) continue; const node = layers[n];
        node.style.transformOrigin = org;
        node.style.transform = `translate3d(${(-C.mx * a).toFixed(2)}px, ${(-C.my * a * 0.6).toFixed(2)}px, 0) scale(${(1 + e * zoom * ZOOM).toFixed(4)})`;
      }
      scrim.style.opacity = ((el.dataset.dark === '1' ? DIM_NIGHT : DIM) * clamp((p - 0.2) / 0.4, 0, 1)).toFixed(3);
      if (!lite) for (const m of motes) { const d = parseFloat(m.dataset.dp); m.style.transform = `translate3d(${(-C.mx * 90 * d).toFixed(1)}px, ${(-C.my * 60 * d - p * 160 * d).toFixed(1)}px, 0)`; }
      // the word shares the building's transform, so it stays attached to it while the camera moves, and rises from behind it as the page scrolls
      const [aw, zw] = LAYERS.campus, a2 = aw * (1 - e * 0.55);
      word.style.transform = `translate3d(${(-C.mx * a2).toFixed(2)}px, ${(-C.my * a2 * 0.6).toFixed(2)}px, 0) scale(${(1 + e * zw * ZOOM).toFixed(4)})`; word.style.opacity = gone;
      const rise = reduce ? 1 : clamp(p / RISE, 0, 1), k = easeOut(rise);
      for (const l of letters) { l.style.transform = `translateY(${((1 - k) * hide).toFixed(1)}px)`; l.style.opacity = rise > 0.001 ? 1 : 0; }
      const w = clamp((p - 0.55) * 4, 0, 1); welcome.style.opacity = w; welcome.style.pointerEvents = w > 0.5 ? 'auto' : 'none'; welcome.style.transform = `translate(-50%, -50%) scale(${(0.94 + w * 0.06).toFixed(3)})`;
      cue.style.opacity = 1 - clamp(p * 12, 0, 1); hint.style.opacity = 1 - clamp(p * 6, 0, 1); prog.style.width = `${(p * 100).toFixed(1)}%`;
    }

    stick.addEventListener('pointermove', onMove, { passive: true }); stick.addEventListener('pointerleave', onLeave);
    const io = new IntersectionObserver(([en]) => { visible = en.isIntersecting; }, { rootMargin: '10% 0px' }); io.observe(el);
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); io.disconnect(); ro.disconnect(); stick.removeEventListener('pointermove', onMove); stick.removeEventListener('pointerleave', onLeave); };
  }, []);

  return (
    <section className={`ht ${ready ? 'ready' : ''}`} ref={root} id="top" data-dark={dark ? '1' : '0'}>
      <div className="ht-stick">
        <div className="ht-stack" role="img" aria-label="Photograph of the Central Library building at Sri Vasavi Engineering College, Tadepalligudem">
          <div className="ht-sky" data-l="sky"><div className="ht-stars" /></div>
          <div className="ht-sun" data-l="sun" />
          <div className="ht-word" aria-hidden="true"><div className="ht-word-in">{[...WORD].map((ch, i) => (ch === ' ' ? <span key={i} className="sp" /> : <span key={i}>{ch}</span>))}</div></div>
          <img className="ht-img" alt="" aria-hidden="true" data-l="campus" decoding="async" fetchpriority="high" onLoad={(e) => markReady(e.currentTarget)} ref={(n) => { if (n && n.complete && n.naturalWidth) markReady(n); }} {...IMG('cut')} />
          <img className="ht-img" alt="" aria-hidden="true" data-l="sides" decoding="async" fetchpriority="low" {...IMG('sides')} />
          <img className="ht-img" alt="" aria-hidden="true" data-l="fg" decoding="async" fetchpriority="low" {...IMG('fg')} />
          <img className="ht-img" alt="" aria-hidden="true" data-l="branch" decoding="async" fetchpriority="low" {...IMG('branch')} />
          <div className="ht-tint" />
        </div>
        <div className="ht-scrim" />
        <div className="ht-motes" aria-hidden="true">{MOTES.map((m, i) => <i key={i} data-dp={m.d} style={{ left: `${m.l}%`, top: `${m.t}%`, width: m.s, height: m.s, animationDelay: `${m.a}s` }} />)}</div>
        <div className="ht-vig" />

        <div className="ht-welcome">
          <span className="eyebrow">Step inside</span>
          <h2>Welcome to your classroom.</h2>
          <div className="lp-ctas" style={{ justifyContent: 'center' }}>
            <Link to="/login" className="btn btn-primary btn-lg min-h-[48px]"><Icon name="login" /> Sign in</Link>
            <button type="button" className="btn btn-lg min-h-[48px]" onClick={onExplore}>Scroll for more <Icon name="chevD" /></button>
          </div>
        </div>
        <span className="ht-hint"><Icon name="sparkles" /><span className="ht-hint-fine">Move the mouse · scroll to walk in</span><span className="ht-hint-touch">Scroll to walk in</span></span>
        <div className="ht-cue" aria-hidden="true">Scroll<b /></div>
        <div className="ht-prog" aria-hidden="true"><i /></div>
      </div>
    </section>
  );
}

export default function Landing() {
  const root = useRef(null);
  const [menu, setMenu] = useState(false);
  const [portal, setPortal] = useState('Student');
  const { theme } = useTheme();

  // Page-level motion: pointer-driven CSS vars, 3D tilt on tiles, fade-in reveals, call-to-action photo parallax.
  useEffect(() => {
    const el = root.current;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const cta = el.querySelector('.lp-ctabg'), hero = el.querySelector('#top'), stickEl = hero?.querySelector('.ht-stick'), back = el.querySelector('.lp-back');
    const lite = matchMedia('(pointer: coarse), (max-width: 767px)').matches; // touch screens skip the page parallax and the card dimming
    // The deck: card i pins at tops[i] (each a few pixels lower than the one before, so the edges of the cards underneath stay visible). The nearer the next card
    // gets to the pinned one, the more the pinned one shrinks (7%) and dims (28%), so the deck reads as layers.
    // Platform tiles: each slides in from the left or the right in turn and settles as it reaches the middle of the screen
    const slides = [...el.querySelectorAll('.lp-slide')];
    // Portals: the big role name behind the panel slides sideways with the scroll, while the panel and its list float at their own, slower speeds
    const bigtype = el.querySelector('.lp-bigtype'), floater = el.querySelector('.lp-float');
    const deck = [...el.querySelectorAll('.lp-stack .lp-dept')], tops = [];
    const layoutDeck = () => { const sm = innerWidth < 768, base = sm ? 84 : 100, step = sm ? 10 : 14; deck.forEach((c, i) => { tops[i] = base + i * step; c.style.top = `${tops[i]}px`; }); };
    layoutDeck(); addEventListener('resize', layoutDeck);
    let tick = false, heroFlag = '';
    const onScroll = () => {
      if (tick) return; tick = true;
      requestAnimationFrame(() => {
        tick = false;
        const vh = innerHeight, y = scrollY;
        // everything is measured first and written afterwards: alternating the two made the browser redo the layout for every element on every frame
        const floatR = !reduce && floater ? floater.getBoundingClientRect() : null;
        const slideR = reduce ? [] : slides.map((s) => s.getBoundingClientRect());
        const deckTop = reduce ? [] : deck.map((d) => d.getBoundingClientRect().top);
        const ctaR = cta && !reduce ? cta.parentElement.getBoundingClientRect() : null;
        const heroEnd = (hero?.offsetHeight || 0) - (stickEl?.clientHeight || vh);
        if (!lite) back?.style.setProperty('--p', Math.min(1, y / Math.max(1, vh * 1.2)).toFixed(3)); // only the backdrop reads --p, so it is set there and not on the whole page
        // over the photo the top bar is bare (white text, hairline); once the hero has scrolled away it becomes the usual glass pill
        const flag = y < Math.max(80, heroEnd) ? '1' : '0';
        if (flag !== heroFlag) { heroFlag = flag; el.dataset.hero = flag; }
        if (floatR) {
          const c = (floatR.top + floatR.height / 2 - vh / 2) / vh, k = clamp(c, -1, 1);
          bigtype.style.transform = `translate3d(${(-c * Math.min(300, innerWidth * 0.3)).toFixed(0)}px, 0, 0)`;
          floater.style.transform = `translate3d(0, ${(k * 28).toFixed(1)}px, 0)`;
          const ul = floater.querySelector('ul'); if (ul) ul.style.transform = `translate3d(0, ${(k * 16).toFixed(1)}px, 0)`;
        }
        slides.forEach((s, i) => {
          const r = slideR[i]; if (!r || r.bottom < -vh * 0.5 || r.top > vh * 1.5) return; // far off screen: nothing to update
          const c = (r.top + r.height / 2 - vh / 2) / vh, a = clamp(c, 0, 1), dir = Number(s.dataset.dir), reach = Math.min(150, innerWidth * 0.26);
          s.style.transform = a ? `translate3d(${(dir * a * reach).toFixed(1)}px, 0, 0) rotate(${(dir * a * 3).toFixed(2)}deg)` : ''; s.style.opacity = (1 - clamp(c - 0.35, 0, 1) * 0.9).toFixed(2);
        });
        if (!reduce) deck.forEach((c, i) => {
          let cover = 0; if (deck[i + 1]) cover = clamp(1 - (deckTop[i + 1] - tops[i]) / Math.max(220, c.offsetHeight * 0.9), 0, 1);
          c.style.transform = cover ? `scale(${(1 - cover * 0.07).toFixed(3)})` : '';
          if (!lite) c.style.filter = cover ? `brightness(${(1 - cover * 0.28).toFixed(3)})` : '';
        });
        if (ctaR) cta.style.transform = `translate3d(0, ${(-(ctaR.top + ctaR.height / 2 - vh / 2) * 0.16).toFixed(1)}px, 0)`;
      });
    };
    addEventListener('scroll', onScroll, { passive: true }); onScroll();
    const tilt = (e) => {
      const t = e.target.closest?.('.lp-tile'); if (!t || reduce) return;
      const r = t.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
      t.style.setProperty('--ry', `${(x * 9).toFixed(2)}deg`); t.style.setProperty('--rx', `${(-y * 9).toFixed(2)}deg`);
    };
    const untilt = (e) => { const t = e.target.closest?.('.lp-tile'); if (t) { t.style.setProperty('--ry', '0deg'); t.style.setProperty('--rx', '0deg'); } };
    el.addEventListener('pointermove', tilt); el.addEventListener('pointerout', untilt);
    const io = new IntersectionObserver((es) => es.forEach((x) => { if (x.isIntersecting) { x.target.classList.add('in'); io.unobserve(x.target); } }), { threshold: 0.12 });
    el.querySelectorAll('.rv').forEach((n) => io.observe(n));
    return () => { removeEventListener('scroll', onScroll); removeEventListener('resize', layoutDeck); io.disconnect(); el.removeEventListener('pointermove', tilt); el.removeEventListener('pointerout', untilt); };
  }, []);

  const go = (id) => { setMenu(false); document.getElementById(id)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); };
  const links = [['branches', 'Branches'], ['features', 'Platform'], ['portals', 'Portals']];

  return (
    <div className="lp-root" ref={root}>
      <Backdrop />
      <header className="fixed left-0 right-0 top-0 z-30 px-3 pt-3 sm:px-6 sm:pt-4">
        <div className="lp-glass lp-bar mx-auto flex max-w-6xl items-center gap-3 rounded-full py-2 pl-3 pr-2 shadow-clay-sm sm:pl-4">
          <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className="flex min-h-[44px] items-center gap-2 border-0 bg-transparent p-0 text-ink" aria-label="Sri Vasavi LMS home">
            <BrandMark /><span className="lp-brand whitespace-nowrap font-display text-base font-semibold leading-none sm:text-lg">Sri Vasavi <span className="text-saffron">LMS</span></span>
          </button>
          <nav className="ml-4 hidden items-center gap-1 lg:flex" aria-label="Sections">
            {links.map(([id, l]) => <button key={id} type="button" onClick={() => go(id)} className="min-h-[44px] whitespace-nowrap rounded-full border-0 bg-transparent px-3 text-sm font-semibold text-muted hover:text-ink">{l}</button>)}
          </nav>
          <div className="flex-1" />
          <ThemeSwitcher className="hidden md:flex" />
          <Link to="/login" className="btn btn-primary lp-login min-h-[44px]"><Icon name="login" /> <span>Login</span></Link>
          <button type="button" className="grid h-11 w-11 place-items-center rounded-full border-0 bg-surface text-ink shadow-clay-sm lg:hidden" aria-expanded={menu} aria-label="Menu" onClick={() => setMenu((m) => !m)}><Icon name={menu ? 'x' : 'menu'} /></button>
        </div>
        {menu && (
          <div className="lp-glass mx-auto mt-2 grid max-w-6xl gap-1 rounded-3xl p-3 shadow-clay lg:hidden">
            {links.map(([id, l]) => <button key={id} type="button" onClick={() => go(id)} className="min-h-[44px] rounded-2xl border-0 bg-transparent px-4 text-left text-sm font-semibold text-ink">{l}</button>)}
            <ThemeSwitcher className="mt-1 justify-between px-1 md:hidden" />
          </div>
        )}
      </header>

      <main style={{ margin: 0 }}>
        <HeroTour dark={theme === 'dark'} onExplore={() => go('features')} />

        <div className="lp-wrap lp-stats-wrap">
          <div className="lp-stats2">
            {[['1998', 'Established'], ['NAAC A', 'Accreditation'], ['8', 'Engineering branches'], ['35k', 'Students supported']].map(([b, s], i) => (
              <div className="clay lp-stat rv" key={s} style={{ '--i': i }}><b>{b}</b><span>{s}</span></div>
            ))}
          </div>
        </div>

        <section id="branches" className="lp-section lp-wrap">
          <span className="eyebrow rv">Departments</span>
          <h2 className="lp-h2 rv" style={{ '--i': 1 }}>Eight branches, one consistent learning experience</h2>
          <p className="lp-lead rv" style={{ '--i': 2 }}>Every department follows the same structure — course, units, topics — so students and faculty always know where to find things.</p>
          <div className="lp-stack">
            {BRANCHES.map(([code, name, text, icon, crop]) => (
              <article key={code} className="lp-dept clay">
                <div className={`lp-thumb t-${crop}`} role="img" aria-label={`${name} campus view`}><span className="lp-ico"><Icon name={icon} /></span></div>
                <div className="lp-dept-body"><span className="lp-code">{code}</span><h3>{name}</h3><p>{text}</p></div>
              </article>
            ))}
          </div>
        </section>

        <section id="features" className="lp-section lp-wrap">
          <div className="lp-split">
            <div className="lp-split-l">
              <span className="eyebrow rv">Platform</span>
              <h2 className="lp-h2 rv" style={{ '--i': 1 }}>Built for rigour, designed for clarity</h2>
              <p className="lp-lead rv" style={{ '--i': 2 }}>Academic integrity rules are enforced on the server, not just in the browser, so progress and results can be trusted.</p>
            </div>
            <div className="lp-feats">
              {FEATURES.map(([icon, t, d], i) => (
                <div key={t} className="lp-slide" data-dir={i % 2 ? 1 : -1}><article className="lp-tile lp-glass"><div className="lp-ico"><Icon name={icon} /></div><h3>{t}</h3><p>{d}</p></article></div>
              ))}
            </div>
          </div>
        </section>

        <section id="portals" className="lp-section lp-wrap">
          <span className="eyebrow rv">Portals</span>
          <h2 className="lp-h2 rv" style={{ '--i': 1 }}>The right workspace for every role</h2>
          <div className="lp-portal-stage">
            <div className="lp-bigtype" aria-hidden="true">{portal}</div>
            <div className="seg lp-seg rv" role="tablist" style={{ '--i': 2 }}>{Object.keys(PORTALS).map((r) => <button key={r} role="tab" aria-selected={portal === r} className={portal === r ? 'on' : ''} onClick={() => setPortal(r)}>{r}</button>)}</div>
            <div className="lp-float">
              <div className="clay lp-portal rv" style={{ '--i': 3 }}>
                <div><h3 className="display" style={{ fontSize: '1.5rem', margin: '0 0 8px' }}>{portal} portal</h3><p className="muted">Switch roles instantly if you hold more than one — for example HOD and Faculty.</p></div>
                <ul>{PORTALS[portal].map((x) => <li key={x}><Icon name="check" /><span>{x}</span></li>)}</ul>
              </div>
            </div>
          </div>
        </section>

        <section className="lp-section lp-wrap" style={{ paddingTop: 0 }}>
          <div className="lp-band rv">
            <div className="lp-ctabg" aria-hidden="true" />
            <div className="lp-band-in">
              <h2>Ready to continue learning?</h2>
              <p style={{ margin: '0 0 20px', opacity: .92 }}>Sign in with your registration or staff ID.</p>
              <Link to="/login" className="btn btn-gold btn-lg min-h-[48px]"><Icon name="login" /> Login</Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="lp-footer"><div className="lp-wrap" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between' }}>
        <span>© Sri Vasavi Engineering College, Tadepalligudem</span><span>Learning Management System</span></div></footer>
    </div>
  );
}
