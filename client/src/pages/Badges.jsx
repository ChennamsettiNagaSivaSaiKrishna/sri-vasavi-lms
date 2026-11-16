import Loader from '../components/Loader.jsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import Badge, { BadgeIcon } from '../components/Badge.jsx';
import { api } from '../api/client.js';
import { useUI } from '../context/UIContext.jsx';
import { useUIConfig } from '../context/UIConfigContext.jsx';

// What each badge is called here and the sample text it shows in the editor.
const KIND = {
  new: { name: 'New content', sample: 'NEW', where: 'Topics, items and course cards: added in the last 7 days and not finished yet' },
  updated: { name: 'Updated content', sample: 'UPDATED', where: 'Content a student finished that the faculty changed later' },
  resume: { name: 'Resume / Continue', sample: 'Resume at 4:20', where: 'A topic or video started but not finished; “Continue” on the course card' },
  closes: { name: 'Quiz closing soon', sample: 'Closes in 24 h', where: 'Live quizzes closing within 48 hours that the student has not taken' },
  live: { name: 'Quiz live', sample: 'Live now', where: 'Quizzes open right now' },
  missed: { name: 'Quiz missed', sample: 'Missed', where: 'Quizzes that closed without an attempt' },
  certificate: { name: 'Certificate ready', sample: 'Certificate ready', where: 'Course cards at 100%' },
  unread: { name: 'Unread count', sample: null, where: 'Messages and Notice Board in the menu, and the bell at the top' },
};
const STYLE_NAME = {
  solid: 'Solid', soft: 'Soft tint', outline: 'Outline', clay: 'Glossy clay', 'clay-bubble': 'Clay + icon bubble', sticker: 'Sticker', 'sticker-filled': 'Filled sticker',
  stamp: 'Stamp', jelly: 'Jelly', button3d: '3D button', neon: 'Neon glow', ribbon: 'Ribbon', glass: 'Glass', dot: 'Dot',
};
const ANIM_NAME = { none: 'No animation', pulse: 'Pulse', glow: 'Glow', shine: 'Shine', bounce: 'Bounce', wiggle: 'Wiggle', beacon: 'Beacon', float: 'Float', draw: 'Draw-in (icon)' };
const WEIGHT_NAME = { line: 'Line', bold: 'Bold', solid: 'Solid', duo: 'Duotone' };
const HOLDER_NAME = { none: 'None', circle: 'Circle', square: 'Rounded square', ring: 'Ring', hex: 'Hexagon', glass: 'Glass bubble', seal: 'Seal', capsule: 'Capsule', dot: 'Notification dot' };
const ICON_NAME = { sparkle: 'Sparkle', star: 'Star', check: 'Tick', checkCircle: 'Tick in circle', refresh: 'Refresh', undo: 'Back', play: 'Play', playCircle: 'Play in circle', alarm: 'Alarm clock',
  hourglass: 'Hourglass', timer: 'Timer', live: 'Live signal', dot: 'Dot', x: 'Cross', xCircle: 'Cross in circle', alert: 'Warning', flame: 'Flame', zap: 'Lightning', cap: 'Graduation cap',
  trophy: 'Trophy', medal: 'Medal', bell: 'Bell', megaphone: 'Megaphone', mail: 'Mail', heart: 'Heart', bookmark: 'Bookmark', flag: 'Flag', clock: 'Clock', eye: 'Eye', gift: 'Gift', rocket: 'Rocket', crown: 'Crown' };
// Colour pairs (main, light end of the gradient) the admin can pick with one tap
const PALETTE = [['#e0662a', '#ff9a5a'], ['#d62828', '#f35b5b'], ['#c98a06', '#f2bc3b'], ['#1f9d55', '#4cc785'], ['#0e8f8f', '#38c7c0'], ['#2f6fdb', '#6aa1ff'],
  ['#5b4bd6', '#8a7cf2'], ['#b03ab5', '#e07ae4'], ['#d6336c', '#f783ac'], ['#8f2a3c', '#c04a5e'], ['#3d3a4a', '#6e6a80'], ['#7a5c3e', '#b38b62']];

const sample = (kind, look) => (kind === 'unread' ? <Badge kind={kind} look={look} count={3} /> : <Badge kind={kind} look={look}>{KIND[kind].sample}</Badge>);

// The badges on copies of the real screens, drawn with the draft look.
function OnScreens({ draft }) {
  const B = (k, text, extra) => <Badge kind={k} look={draft[k]} {...extra}>{text}</Badge>;
  return (
    <div className="bdg-mock">
      <div className="mock-card">
        <small className="muted">Menu</small>
        <div className="mock-nav"><Icon name="bell" /> Messages &amp; Documents {B('unread', null, { count: 3 })}</div>
        <div className="mock-nav"><Icon name="megaphone" /> Notice Board {B('unread', null, { count: 12 })}</div>
      </div>
      <div className="mock-card">
        <small className="muted">Course cards</small>
        <div className="mock-row"><b>Python Programming</b>{B('new', '2 NEW')}{B('updated', 'UPDATED')}{B('resume', 'Continue')}</div>
        <div className="progress-row"><div className="progress"><span style={{ width: '38%' }} /></div><b>38%</b></div>
        <div className="mock-row"><b>Java Basics</b>{B('certificate', 'Certificate ready')}</div>
      </div>
      <div className="mock-card">
        <small className="muted">Tests &amp; Quizzes</small>
        <div className="mock-row">{B('live', 'Live now')}{B('closes', 'Closes in 24 h')}<span className="muted small">Closes 17 Nov, 11:03 pm</span></div>
        <b>python quiz</b>
        <div className="mock-row">{B('missed', 'Missed')}<span className="muted small">Unit 1 test · the deadline has passed</span></div>
      </div>
      <div className="mock-card">
        <small className="muted">Inside a course</small>
        <div className="mock-topic"><b>Loops {B('new', 'NEW')}</b><span className="chip">Pending</span></div>
        <div className="mock-topic"><b>Introduction {B('updated', 'UPDATED')}</b><span className="chip chip-green">Done</span></div>
        <div className="mock-topic"><b>Variables explained {B('resume', 'Resume at 4:20')}</b><span className="muted small">Video · 12:30</span></div>
      </div>
    </div>
  );
}

export default function Badges() {
  const { toast, modal } = useUI();
  const { reload } = useUIConfig();
  const [opts, setOpts] = useState(null);
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState(null);
  const [kind, setKind] = useState('new');
  const [view, setView] = useState('screens');
  const [busy, setBusy] = useState(false);
  const previewRef = useRef(null);

  useEffect(() => { api.get('/admin/badges').then((d) => { setOpts(d.options); setSaved(d.badges); setDraft(d.badges); }).catch((e) => toast(e.message, 'warn')); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = useMemo(() => !!saved && JSON.stringify(saved) !== JSON.stringify(draft), [saved, draft]);
  if (!draft || !opts) return <div className="page"><Loader label="Loading badges…" /></div>;

  const cur = draft[kind];
  const set = (patch) => setDraft((d) => ({ ...d, [kind]: { ...d[kind], ...patch } }));
  const toAll = () => setDraft((d) => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, { ...v, style: cur.style, weight: cur.weight, holder: cur.holder, anim: k === 'unread' ? v.anim : cur.anim, rotate: k === 'unread' ? v.rotate : cur.rotate }])));
  const save = async () => {
    setBusy(true);
    try { const r = await api.put('/admin/badges', { badges: draft }); setSaved(r.badges); setDraft(r.badges); await reload(); toast('Badges saved — everyone sees the new look now', 'success'); } catch (e) { toast(e.message, 'warn'); } finally { setBusy(false); }
  };
  const resetAll = () => modal({ title: 'Reset every badge?', body: <p>All badges go back to the built-in look (glossy clay, original colours and icons). This replaces the saved look.</p>, tone: 'danger',
    actions: [{ label: 'Cancel', onClick: (c) => c() }, { label: 'Reset', cls: 'btn-primary', onClick: async (c) => { c(); try { const r = await api.del('/admin/badges'); setSaved(r.badges); setDraft(r.badges); await reload(); toast('Badges reset to the built-in look', 'success'); } catch (e) { toast(e.message, 'warn'); } } }] });

  return (
    <div className="page">
      <header className="page-head"><div><span className="eyebrow">Admin</span><h1 className="display">Badges</h1>
        <p className="muted">Choose how badges look across the app: style, colours, icon, animation and tilt. Changes show in the preview straight away and reach everyone when you save.</p></div></header>

      <section className="clay pad" style={{ display: 'grid', gap: 10 }}>
        <div className="row gap" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <b className="grow">Which badge</b>
          {dirty && <span className="chip chip-amber">Unsaved changes</span>}
        </div>
        <div className="bdg-kinds" role="tablist" aria-label="Badge to edit">
          {opts.kinds.map((k) => (
            <button key={k} type="button" role="tab" aria-selected={k === kind} className={k === kind ? 'on' : ''} onClick={() => setKind(k)}>{sample(k, draft[k])}<span className="small">{KIND[k].name}</span></button>
          ))}
        </div>
        <small className="muted">{KIND[kind].where}</small>
      </section>

      <div className="bdg-admin">
        <div style={{ display: 'grid', gap: 16, minWidth: 0 }}>
          <section className="clay pad" style={{ display: 'grid', gap: 12 }}>
            <h3 style={{ margin: 0 }}>{KIND[kind].name}</h3>
            <div className="bdg-stage">{sample(kind, cur)}</div>
          </section>

          <section className="clay pad" style={{ display: 'grid', gap: 10 }}>
            <h3 style={{ margin: 0 }}>Style</h3>
            <div className="bdg-pickgrid">
              {opts.styles.map((s) => (
                <button key={s} type="button" className={cur.style === s ? 'on' : ''} aria-pressed={cur.style === s} onClick={() => set({ style: s })}>
                  {sample(kind, { ...cur, style: s, anim: 'none', rotate: 0 })}<span>{STYLE_NAME[s] || s}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="clay pad" style={{ display: 'grid', gap: 12 }}>
            <h3 style={{ margin: 0 }}>Colours</h3>
            <div className="bdg-colors">
              <label>Main<input type="color" value={cur.color} onChange={(e) => set({ color: e.target.value })} /></label>
              <label>Gradient end<input type="color" value={cur.color2} onChange={(e) => set({ color2: e.target.value })} /></label>
              <small className="muted" style={{ flex: '1 1 200px' }}>The gradient end is used by the clay, jelly, neon, 3D and glass styles.</small>
            </div>
            <div className="bdg-swatches" aria-label="Quick colours">
              {PALETTE.map(([a, b]) => <button key={a} type="button" title={a} aria-label={`Colour ${a}`} style={{ background: `linear-gradient(135deg, ${b}, ${a})` }} onClick={() => set({ color: a, color2: b })} />)}
            </div>
          </section>

          <section className="clay pad" style={{ display: 'grid', gap: 10 }}>
            <div className="row gap" style={{ alignItems: 'center' }}>
              <h3 className="grow" style={{ margin: 0 }}>Icon</h3>
              {kind !== 'unread' && <label className="row gap" style={{ alignItems: 'center', fontWeight: 700 }}><input type="checkbox" role="switch" checked={cur.showIcon} onChange={(e) => set({ showIcon: e.target.checked })} /> Show icon</label>}
            </div>
            {kind === 'unread'
              ? <small className="muted">The unread count shows only the number.</small>
              : <div className={`bdg-icons bdg-w-${cur.weight}`} style={{ opacity: cur.showIcon ? 1 : 0.45 }}>
                  {opts.icons.map((ic) => <button key={ic} type="button" className={cur.icon === ic ? 'on' : ''} aria-pressed={cur.icon === ic} aria-label={ICON_NAME[ic] || ic} title={ICON_NAME[ic] || ic} onClick={() => set({ icon: ic, showIcon: true })}><BadgeIcon name={ic} /></button>)}
                </div>}
          </section>

          {kind !== 'unread' && (
            <section className="clay pad" style={{ display: 'grid', gap: 10, opacity: cur.showIcon ? 1 : 0.45 }}>
              <h3 style={{ margin: 0 }}>Icon weight</h3>
              <div className="bdg-pickgrid">
                {opts.weights.map((w) => (
                  <button key={w} type="button" className={cur.weight === w ? 'on' : ''} aria-pressed={cur.weight === w} onClick={() => set({ weight: w, showIcon: true })}>
                    {sample(kind, { ...cur, weight: w, showIcon: true, anim: 'none', rotate: 0 })}<span>{WEIGHT_NAME[w] || w}</span>
                  </button>
                ))}
              </div>
              <small className="muted">Most visible on Sticker, Outline and Soft tint badges, where the icon is in colour.</small>
            </section>
          )}

          {kind !== 'unread' && (
            <section className="clay pad" style={{ display: 'grid', gap: 10, opacity: cur.showIcon ? 1 : 0.45 }}>
              <h3 style={{ margin: 0 }}>Icon holder</h3>
              <div className="bdg-pickgrid">
                {opts.holders.map((h) => (
                  <button key={h} type="button" className={cur.holder === h ? 'on' : ''} aria-pressed={cur.holder === h} onClick={() => set({ holder: h, showIcon: true })}>
                    {sample(kind, { ...cur, holder: h, showIcon: true, anim: 'none', rotate: 0 })}<span>{HOLDER_NAME[h] || h}</span>
                  </button>
                ))}
              </div>
              <small className="muted">The shape the icon sits in. On filled badges it is white; on light badges it takes the badge colour.</small>
            </section>
          )}

          <section className="clay pad" style={{ display: 'grid', gap: 10 }}>
            <h3 style={{ margin: 0 }}>Animation</h3>
            <div className="bdg-pickgrid">
              {opts.anims.map((a) => (
                <button key={a} type="button" className={cur.anim === a ? 'on' : ''} aria-pressed={cur.anim === a} onClick={() => set({ anim: a })}>
                  {sample(kind, { ...cur, anim: a })}<span>{ANIM_NAME[a] || a}</span>
                </button>
              ))}
            </div>
            <small className="muted">People who switched off motion on their device always see the badge still.</small>
          </section>

          <section className="clay pad" style={{ display: 'grid', gap: 10 }}>
            <div className="row gap" style={{ alignItems: 'center' }}><h3 className="grow" style={{ margin: 0 }}>Rotate</h3><b>{cur.rotate}°</b></div>
            <input type="range" min={opts.rotate[0]} max={opts.rotate[1]} step={1} value={cur.rotate} onChange={(e) => set({ rotate: Number(e.target.value) })} aria-label="Rotation in degrees" />
            <div className="row gap" style={{ flexWrap: 'wrap' }}>
              {[-10, -5, -3, 0, 3, 5, 10].map((r) => <button key={r} type="button" className={`btn btn-sm ${cur.rotate === r ? 'btn-primary' : ''}`} onClick={() => set({ rotate: r })}>{r > 0 ? `+${r}` : r}°</button>)}
            </div>
          </section>

          <section className="clay pad row gap" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
            <button type="button" className="btn btn-sm" onClick={toAll}><Icon name="copy" /> Use this style, icon weight, holder, animation and tilt for every badge</button>
            <button type="button" className="btn btn-sm" onClick={() => set(saved[kind])} disabled={JSON.stringify(saved[kind]) === JSON.stringify(cur)}><Icon name="undo" /> Undo changes to this badge</button>
          </section>
        </div>

        <section className="clay pad bdg-preview" ref={previewRef} style={{ display: 'grid', gap: 12, minWidth: 0 }}>
          <div className="row gap" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
            <h3 className="grow" style={{ margin: 0 }}><Icon name="eye" /> Preview</h3>
            <div className="switch" role="tablist">
              <button type="button" role="tab" aria-selected={view === 'screens'} className={`btn btn-sm ${view === 'screens' ? 'btn-primary' : ''}`} onClick={() => setView('screens')}>On screens</button>
              <button type="button" role="tab" aria-selected={view === 'all'} className={`btn btn-sm ${view === 'all' ? 'btn-primary' : ''}`} onClick={() => setView('all')}>All badges</button>
              <button type="button" role="tab" aria-selected={view === 'compare'} className={`btn btn-sm ${view === 'compare' ? 'btn-primary' : ''}`} onClick={() => setView('compare')}>Before / after</button>
            </div>
          </div>
          {view === 'screens' && <OnScreens draft={draft} />}
          {view === 'all' && <div className="mock-row" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>{opts.kinds.map((k) => <span key={k}>{sample(k, draft[k])}</span>)}</div>}
          {view === 'compare' && (
            <div style={{ display: 'grid', gap: 10 }}>
              {opts.kinds.map((k) => (
                <div key={k} className="row gap" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
                  <span className="small" style={{ width: 140 }}>{KIND[k].name}</span>{sample(k, saved[k])}<Icon name="chevR" />{sample(k, draft[k])}
                </div>
              ))}
            </div>
          )}
          <div className="row gap end" style={{ flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-sm" onClick={resetAll}><Icon name="rotate" /> Reset to built-in</button>
            <button type="button" className="btn btn-sm" disabled={!dirty || busy} onClick={() => setDraft(saved)}>Discard changes</button>
            <button type="button" className="btn btn-primary" disabled={!dirty || busy} onClick={save}><Icon name="save" /> {busy ? 'Saving…' : 'Save badges'}</button>
          </div>
        </section>
      </div>

      {/* on phones the preview sits below the editor: a floating button jumps to it */}
      <button type="button" className="btn btn-primary bdg-jump" onClick={() => previewRef.current && previewRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' })}><Icon name="eye" /> Preview{dirty ? ' •' : ''}</button>
    </div>
  );
}
