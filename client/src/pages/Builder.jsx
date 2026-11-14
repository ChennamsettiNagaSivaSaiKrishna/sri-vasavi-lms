import Loader from '../components/Loader.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { ROLE_LABEL } from '../utils/roles.js';
import { baseNav } from '../utils/nav.js';
import { DEFAULT_DASHBOARD } from './RoleHome.jsx';
import Designer, { Size } from './builder/Designer.jsx';
import { widthCss } from '../utils/widgetLayout.js';
import { uid } from './builder/model.js';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { useUIConfig } from '../context/UIConfigContext.jsx';
import { exportTable } from '../utils/exporter.js';

const sel0 = { width: '100%', border: 0, background: 'transparent', font: 'inherit', color: 'inherit' };
const TABS = [['pages', 'Pages & dashboards'], ['nav', 'Navigation'], ['blocks', 'Screen components'], ['roles', 'Roles'], ['subs', 'Form submissions']];
const slugify = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 38);
const label = (r) => ROLE_LABEL[r] || r;

function RoleSelect({ roles, value, onChange, all, name = 'Role' }) {
  return <label className="field" style={{ minWidth: 200 }}><span>{name}</span><div className="input-wrap"><select style={sel0} value={value} onChange={(e) => onChange(e.target.value)}>{all && <option value="">All roles</option>}{roles.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</select></div></label>;
}

// ===================== Pages & dashboards =====================
function PagesTab({ reg, roleFilter, setRoleFilter, analytics, stats, reloadPages, pages, reloadUI }) {
  const { user } = useAuth();
  const { toast, modal } = useUI();
  const [doc, setDoc] = useState(null);       // { kind:'page'|'home', id?, slug, title, icon, roles, published, layout, dirty }
  const [homes, setHomes] = useState({});     // role -> saved?
  const ctx = useMemo(() => ({ user, analytics, stats }), [user, analytics, stats]);

  useEffect(() => { let alive = true; Promise.all(reg.roles.map((r) => api.get(`/admin/layouts/${r.key}`).then((d) => [r.key, !!d.widgets]).catch(() => [r.key, false]))).then((e) => alive && setHomes(Object.fromEntries(e))); return () => { alive = false; }; }, [reg.roles.length, doc?.kind === 'home' && doc?.role]); // eslint-disable-line react-hooks/exhaustive-deps

  const confirmLeave = (go) => (doc?.dirty ? modal({ title: 'Discard unsaved changes?', body: <p>You have changes that are not saved.</p>, actions: [{ label: 'Keep editing', onClick: (c) => c() }, { label: 'Discard', cls: 'btn-primary', onClick: (c) => { c(); go(); } }] }) : go());
  const openHome = (role) => confirmLeave(async () => { const d = await api.get(`/admin/layouts/${role}`); setDoc({ kind: 'home', role, title: `Home dashboard — ${label(role)}`, layout: d.widgets || [], dirty: false, saved: !!d.widgets }); });
  const openPage = (id) => confirmLeave(async () => { const d = await api.get(`/admin/ui/pages/${id}`); setDoc({ kind: 'page', ...d.page, dirty: false }); });
  const newPage = () => confirmLeave(() => setDoc({ kind: 'page', id: null, slug: '', title: '', icon: 'file', roles: roleFilter ? [roleFilter] : [], published: false, layout: [], dirty: true }));
  const edit = (d) => setDoc({ ...d, dirty: true });

  const save = async () => {
    try {
      if (doc.kind === 'home') { const r = await api.put(`/admin/layouts/${doc.role}`, { widgets: doc.layout }); setDoc({ ...doc, layout: r.widgets, dirty: false, saved: true }); toast(`Dashboard saved for ${label(doc.role)}`, 'success'); }
      else {
        const body = { slug: doc.slug, title: doc.title, icon: doc.icon, roles: doc.roles, published: doc.published, layout: doc.layout };
        if (doc.id) { await api.put(`/admin/ui/pages/${doc.id}`, body); setDoc({ ...doc, dirty: false }); toast('Page saved', 'success'); }
        else { const r = await api.post('/admin/ui/pages', body); setDoc({ ...doc, id: r.id, dirty: false }); toast('Page created', 'success'); }
        reloadPages();
      }
      reloadUI();
    } catch (e) { toast(e.message, 'warn'); }
  };
  const del = () => modal({ title: doc.kind === 'home' ? 'Reset this dashboard?' : 'Delete this page?', body: <p>{doc.kind === 'home' ? `${label(doc.role)} goes back to the default screen.` : `"${doc.title}" disappears from every role's navigation. Submissions already collected are kept.`}</p>, tone: 'danger',
    actions: [{ label: 'Cancel', onClick: (c) => c() }, { label: doc.kind === 'home' ? 'Reset' : 'Delete', cls: 'btn-primary', onClick: async (c) => { c(); try { if (doc.kind === 'home') await api.del(`/admin/layouts/${doc.role}`); else await api.del(`/admin/ui/pages/${doc.id}`); toast('Done', 'success'); setDoc(null); reloadPages(); reloadUI(); } catch (e) { toast(e.message, 'warn'); } } }] });

  const shownRoles = reg.roles.filter((r) => !roleFilter || r.key === roleFilter);
  const shownPages = pages.filter((p) => !roleFilter || p.roles.includes(roleFilter));

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <section className="clay pad" style={{ display: 'grid', gap: 12 }}>
        <div className="row gap">
          <RoleSelect roles={reg.roles} value={roleFilter} onChange={setRoleFilter} all name="Filter by role" />
          <span className="grow" /><button className="btn btn-primary" onClick={newPage}><Icon name="sparkles" /> New page / tab</button>
        </div>
        <div className="row gap" style={{ alignItems: 'stretch' }}>
          {shownRoles.map((r) => <button key={r.key} className={`btn btn-sm ${doc?.kind === 'home' && doc.role === r.key ? 'btn-primary' : ''}`} onClick={() => openHome(r.key)}><Icon name="home" /> Home · {r.label}{homes[r.key] ? ' ●' : ''}</button>)}
          {shownPages.map((p) => <button key={p.id} className={`btn btn-sm ${doc?.id === p.id ? 'btn-primary' : ''}`} onClick={() => openPage(p.id)}><Icon name={p.icon} /> {p.title}{p.published ? '' : ' (draft)'}</button>)}
        </div>
        <small className="muted">● = a custom home dashboard is saved for that role. Pages appear in the sidebar of the roles you choose.</small>
      </section>

      {doc && (
        <>
          <section className="clay pad" style={{ display: 'grid', gap: 12 }}>
            {doc.kind === 'page' ? (
              <div className="form-grid">
                <label className="field"><span>Tab title</span><div className="input-wrap"><input value={doc.title} onChange={(e) => edit({ ...doc, title: e.target.value, slug: doc.id ? doc.slug : slugify(e.target.value) })} required /></div></label>
                <label className="field"><span>Address (/p/…)</span><div className="input-wrap"><input value={doc.slug} disabled={!!doc.id} onChange={(e) => edit({ ...doc, slug: slugify(e.target.value) })} /></div></label>
                <label className="field"><span>Icon</span><div className="input-wrap"><select style={sel0} value={doc.icon} onChange={(e) => edit({ ...doc, icon: e.target.value })}>{reg.icons.map((i) => <option key={i} value={i}>{i}</option>)}</select></div></label>
                <div className="field"><span>Shown to</span><div className="rolepick">{reg.roles.map((r) => <label key={r.key}><input type="checkbox" checked={doc.roles.includes(r.key)} onChange={(e) => edit({ ...doc, roles: e.target.checked ? [...doc.roles, r.key] : doc.roles.filter((x) => x !== r.key) })} /><span>{r.label}</span></label>)}</div></div>
                <label className="switch"><input type="checkbox" checked={doc.published} onChange={(e) => edit({ ...doc, published: e.target.checked })} /><span></span> Published (visible to those roles)</label>
                {doc.published && !doc.roles.length && <p className="err small" role="alert">Pick at least one role in "Shown to" - a published page with no audience is visible to nobody.</p>}
              </div>
            ) : <div className="row gap"><b>{doc.title}</b><span className="chip">{doc.saved ? 'Custom layout saved' : 'Using the default screen'}</span></div>}
            <div className="row gap">
              {doc.kind === 'home' && <button className="btn btn-sm" onClick={() => edit({ ...doc, layout: DEFAULT_DASHBOARD.map((w) => ({ ...w, id: uid(), span: w.width === 'half' ? 6 : w.width === 'third' ? 4 : 12 })) })}>Start from the leadership template</button>}
              <span className="grow" />{doc.dirty && <span className="chip chip-amber">Unsaved</span>}
              {(doc.kind === 'page' ? doc.id : doc.saved) && <button className="btn btn-sm" onClick={del}>{doc.kind === 'home' ? 'Reset to default' : 'Delete page'}</button>}
              <button className="btn btn-primary btn-sm" onClick={save} disabled={doc.kind === 'page' && (!doc.title.trim() || doc.slug.length < 2 || (doc.published && !doc.roles.length)) || (doc.kind === 'home' && !doc.layout.length)}><Icon name="save" /> Save</button>
            </div>
          </section>
          <Designer doc={doc} setDoc={edit} data={reg.data} ctx={ctx} roles={reg.roles} />
        </>
      )}
    </div>
  );
}

// ===================== Navigation =====================
function NavTab({ reg, roles, pages, reloadUI }) {
  const { toast } = useUI();
  const [role, setRole] = useState('student');
  const [rows, setRows] = useState(null);
  const [dirty, setDirty] = useState(false);

  const load = useCallback(async () => {
    const ov = new Map((await api.get(`/admin/ui/nav/${role}`)).items.map((o) => [o.key, o]));
    const items = [...baseNav(role).map((n) => ({ key: n.route, base: n.label, icon: n.icon })), ...pages.filter((p) => p.roles.includes(role)).map((p) => ({ key: `page:${p.slug}`, base: p.title, icon: p.icon, custom: true }))];
    const merged = items.map((it, i) => { const o = ov.get(it.key); return { ...it, label: o?.label || '', iconSel: o?.icon || '', visible: o ? o.visible : true, order: o?.position ?? i * 10 }; }).sort((a, b) => a.order - b.order);
    setRows(merged); setDirty(false);
  }, [role, pages]);
  useEffect(() => { load().catch((e) => toast(e.message, 'warn')); }, [load]); // eslint-disable-line react-hooks/exhaustive-deps

  const upd = (i, patch) => { setRows((l) => l.map((r, x) => (x === i ? { ...r, ...patch } : r))); setDirty(true); };
  const move = (i, d) => { setRows((l) => { const c = l.slice(); const j = i + d; if (j < 0 || j >= c.length) return l; [c[i], c[j]] = [c[j], c[i]]; return c; }); setDirty(true); };
  const save = async () => {
    try { await api.put(`/admin/ui/nav/${role}`, { items: rows.map((r, i) => ({ key: r.key, label: r.label.trim() || null, icon: r.iconSel || null, position: i * 10, visible: r.visible })) }); toast(`Navigation saved for ${label(role)}`, 'success'); setDirty(false); reloadUI(); } catch (e) { toast(e.message, 'warn'); }
  };
  const reset = async () => { try { await api.put(`/admin/ui/nav/${role}`, { items: [] }); toast('Back to the default tabs', 'success'); load(); reloadUI(); } catch (e) { toast(e.message, 'warn'); } };

  return (
    <section className="clay pad" style={{ display: 'grid', gap: 12 }}>
      <div className="row gap"><RoleSelect roles={reg.roles} value={role} onChange={setRole} /><span className="grow" />{dirty && <span className="chip chip-amber">Unsaved</span>}<button className="btn btn-sm" onClick={reset}>Reset to default</button><button className="btn btn-primary btn-sm" onClick={save}><Icon name="save" /> Save</button></div>
      <p className="muted small">Rename, re-icon, reorder or hide every tab of this role, including the pages you built. Hiding a tab closes its screen for that role; the data itself stays protected by the server's role rules. Personal Information cannot be hidden, and neither can the Admin's UI Builder once it is open (it stays out of every menu until the access code on the Personal Information page is entered).</p>
      <div className="tbl-wrap"><table className="tbl cards"><thead><tr><th>Tab</th><th>Label shown</th><th>Icon</th><th>Visible</th><th>Order</th></tr></thead><tbody>
        {(rows || []).map((r, i) => (
          <tr key={r.key || 'home'}>
            <td data-l="Tab"><b>{r.base}</b>{r.custom && <span className="chip" style={{ marginLeft: 6 }}>custom</span>}</td>
            <td data-l="Label"><div className="input-wrap"><input value={r.label} placeholder={r.base} onChange={(e) => upd(i, { label: e.target.value })} /></div></td>
            <td data-l="Icon"><div className="input-wrap" style={{ minWidth: 150 }}><select style={sel0} value={r.iconSel} onChange={(e) => upd(i, { iconSel: e.target.value })}><option value="">Default ({r.icon})</option>{reg.icons.map((ic) => <option key={ic} value={ic}>{ic}</option>)}</select></div></td>
            <td data-l="Visible"><label className="switch"><input type="checkbox" checked={r.visible} disabled={r.key === 'profile' || (r.key === 'builder' && role === 'admin')} onChange={(e) => upd(i, { visible: e.target.checked })} /><span></span>{r.visible ? 'Shown' : 'Hidden'}</label></td>
            <td data-l="Order"><div className="row gap"><button className="btn btn-sm" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up"><Icon name="chevU" /></button><button className="btn btn-sm" disabled={i === rows.length - 1} onClick={() => move(i, 1)} aria-label="Move down"><Icon name="chevD" /></button></div></td>
          </tr>
        ))}</tbody></table></div>
      <span hidden>{roles.length}</span>
    </section>
  );
}

// ===================== Screen components =====================
// Visual editor for the built-in screens: every part of a screen is a tile on a canvas. Click one to hide it, resize it (fluid width),
// drag it to a new place, or swap it for widgets built with the designer. Saved per role; the real screens apply it through <Block>.
const SCREEN_ROUTE = { 'Student home': '/', Courses: '/courses', Achievements: '/achievements', 'Personal information': '/profile', 'Leadership dashboard': '/', Users: '/users' };

function BlocksTab({ reg, reloadUI, analytics, stats }) {
  const { toast } = useUI();
  const { user } = useAuth();
  const [role, setRole] = useState('student');
  const [screen, setScreen] = useState('');
  const [state, setState] = useState(null);      // { hidden:Set, map: key -> { position, size, layout } }
  const [selKey, setSelKey] = useState(null);
  const [dragKey, setDragKey] = useState(null);
  const [overKey, setOverKey] = useState(null);
  const [swap, setSwap] = useState(null);        // { key, layout, dirty } while designing a replacement
  const [dirty, setDirty] = useState(false);
  const ctx = useMemo(() => ({ user, analytics, stats }), [user, analytics, stats]);
  const screens = useMemo(() => [...new Set(reg.blocks.map((b) => b.group))], [reg.blocks]);
  useEffect(() => { if (!screen && screens.length) setScreen(screens[0]); }, [screens, screen]);

  useEffect(() => {
    setState(null); setSelKey(null); setSwap(null); setDirty(false);
    Promise.all([api.get(`/admin/ui/blocks/${role}`), api.get(`/admin/ui/block-layout/${role}`)])
      .then(([h, l]) => setState({ hidden: new Set(h.hidden), map: Object.fromEntries(l.items.map((i) => [i.key, { position: i.position, size: i.size, layout: i.layout }])) }))
      .catch((e) => toast(e.message, 'warn'));
  }, [role]); // eslint-disable-line react-hooks/exhaustive-deps

  const tiles = useMemo(() => {
    if (!state) return [];
    return reg.blocks.map((b, i) => ({ ...b, i })).filter((b) => b.group === screen)
      .sort((a, b) => (state.map[a.key]?.position ?? a.i * 10) - (state.map[b.key]?.position ?? b.i * 10));
  }, [state, reg.blocks, screen]);
  const sel = tiles.find((t) => t.key === selKey);
  const meta = sel && state.map[sel.key];

  const patch = (key, p) => { setState((s) => ({ ...s, map: { ...s.map, [key]: { ...s.map[key], ...p } } })); setDirty(true); };
  const toggle = (key) => { setState((s) => { const h = new Set(s.hidden); h.has(key) ? h.delete(key) : h.add(key); return { ...s, hidden: h }; }); setDirty(true); };
  const reorder = (from, to, after = false) => {
    if (from === to) return;
    const keys = tiles.map((t) => t.key).filter((k) => k !== from), at = keys.indexOf(to) + (after ? 1 : 0);
    keys.splice(at < 0 ? keys.length : at, 0, from);
    setState((s) => { const map = { ...s.map }; keys.forEach((k, i) => { map[k] = { ...map[k], position: i * 10 }; }); return { ...s, map }; }); setDirty(true);
  };
  const shift = (key, d) => { const i = tiles.findIndex((t) => t.key === key), j = i + d; if (j < 0 || j >= tiles.length) return; reorder(key, tiles[j].key, d > 0); };

  const save = async () => {
    try {
      const items = Object.entries(state.map).filter(([, v]) => v && (v.position != null || v.size || (v.layout && v.layout.length))).map(([key, v]) => ({ key, position: v.position ?? null, size: v.size || null, layout: v.layout && v.layout.length ? v.layout : null }));
      await api.put(`/admin/ui/blocks/${role}`, { hidden: [...state.hidden] });
      await api.put(`/admin/ui/block-layout/${role}`, { items });
      setDirty(false); toast(`Screens saved for ${label(role)}`, 'success'); reloadUI();
    } catch (e) { toast(e.message, 'warn'); }
  };
  const resetScreen = () => { setState((s) => { const map = { ...s.map }, hidden = new Set(s.hidden); tiles.forEach((t) => { delete map[t.key]; hidden.delete(t.key); }); return { hidden, map }; }); setDirty(true); setSwap(null); };

  const openSwap = () => setSwap({ key: sel.key, layout: meta?.layout || [] });
  const applySwap = () => { patch(swap.key, { layout: swap.layout }); setSwap(null); };

  if (!state) return <section className="clay pad"><Loader label="Loading…" /></section>;
  const route = SCREEN_ROUTE[screen];
  return (
    <section className="clay pad" style={{ display: 'grid', gap: 14 }}>
      <div className="row gap">
        <RoleSelect roles={reg.roles} value={role} onChange={setRole} />
        <label className="field" style={{ minWidth: 200 }}><span>Screen</span><div className="input-wrap"><select style={sel0} value={screen} onChange={(e) => { setScreen(e.target.value); setSelKey(null); setSwap(null); }}>{screens.map((s) => <option key={s} value={s}>{s}</option>)}</select></div></label>
        <span className="grow" />{dirty && <span className="chip chip-amber">Unsaved</span>}
        {route && role === user.activeRole && <a className="btn btn-sm" href={route} target="_blank" rel="noreferrer">Open real screen</a>}
        <button className="btn btn-sm" onClick={resetScreen}>Reset this screen</button>
        <button className="btn btn-primary btn-sm" onClick={save}><Icon name="save" /> Save</button>
      </div>
      <p className="muted small">Each tile is a component of the {screen} screen for {label(role)}. Click a tile to select it, drag tiles to reorder, drag its right edge in the width box to resize, switch it off, or replace it with your own widgets. Changes appear on the real screen after you press Save.</p>

      <div className="builder" style={{ gridTemplateColumns: 'minmax(0, 1fr) 300px' }}>
        <div className="scr-canvas" aria-label={`${screen} screen`} onClick={() => setSelKey(null)}>
          {tiles.map((t) => {
            const m = state.map[t.key] || {}, off = state.hidden.has(t.key), w = m.size ? widthCss({ size: m.size }) : '100%';
            return (
              <div key={t.key} className={`scr-tile ${selKey === t.key ? 'sel' : ''} ${off ? 'off' : ''} ${overKey === t.key ? 'dropt' : ''}`} style={{ width: w, flex: '0 1 auto' }} draggable tabIndex={0}
                onClick={(e) => { e.stopPropagation(); setSelKey(t.key); }} onKeyDown={(e) => { if (e.key === 'Enter') setSelKey(t.key); }}
                onDragStart={(e) => { setDragKey(t.key); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', t.key); }} onDragEnd={() => { setDragKey(null); setOverKey(null); }}
                onDragOver={(e) => { if (dragKey) { e.preventDefault(); setOverKey(t.key); } }} onDragLeave={() => setOverKey((k) => (k === t.key ? null : k))}
                onDrop={(e) => { e.preventDefault(); if (dragKey) reorder(dragKey, t.key, tiles.findIndex((x) => x.key === dragKey) < tiles.findIndex((x) => x.key === t.key)); setDragKey(null); setOverKey(null); }}>
                <div className="row gap" style={{ flexWrap: 'nowrap' }}><b className="grow" style={{ minWidth: 0 }}>{t.label}</b>{off && <span className="chip">Hidden</span>}{m.layout?.length > 0 && <span className="chip chip-green">Custom</span>}{m.size && <span className="chip">{Math.round(m.size.pref)}%</span>}</div>
                <small className="muted mono" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.key}</small>
                <div className="scr-mock" aria-hidden="true" />
              </div>
            );
          })}
        </div>

        <aside className="clay pad" aria-label="Component settings" style={{ display: 'grid', gap: 10, alignContent: 'start' }}>
          <h3>{sel ? sel.label : 'Select a tile'}</h3>
          {!sel ? <p className="muted small">Click a component on the canvas to change it.</p> : (
            <>
              <label className="switch"><input type="checkbox" checked={!state.hidden.has(sel.key)} onChange={() => toggle(sel.key)} /><span></span>{state.hidden.has(sel.key) ? 'Hidden for this role' : 'Shown'}</label>
              <div className="row gap"><button className="btn btn-sm" onClick={() => shift(sel.key, -1)} disabled={tiles[0]?.key === sel.key}><Icon name="chevU" /> Earlier</button><button className="btn btn-sm" onClick={() => shift(sel.key, 1)} disabled={tiles[tiles.length - 1]?.key === sel.key}><Icon name="chevD" /> Later</button></div>
              <Size w={{ size: meta?.size || undefined }} set={(nw) => patch(sel.key, { size: nw.size || null })} />
              <hr style={{ border: 0, borderTop: '1px solid var(--line)', width: '100%' }} />
              <b className="small">Replace with custom widgets</b>
              <p className="muted small">Swap this component for widgets you design (cards, text, filters, metrics…). The built-in version returns when you remove them.</p>
              <div className="row gap"><button className="btn btn-sm" onClick={openSwap}><Icon name="sparkles" /> {meta?.layout?.length ? 'Edit custom widgets' : 'Design replacement'}</button>{meta?.layout?.length > 0 && <button className="btn btn-sm" onClick={() => patch(sel.key, { layout: null })}>Restore built-in</button>}</div>
            </>
          )}
        </aside>
      </div>

      {swap && (
        <div style={{ display: 'grid', gap: 10 }}>
          <div className="row gap"><b>Replacement for "{reg.blocks.find((b) => b.key === swap.key)?.label}"</b><span className="grow" /><button className="btn btn-sm" onClick={() => setSwap(null)}>Cancel</button><button className="btn btn-primary btn-sm" onClick={applySwap}>Use these widgets</button></div>
          <Designer doc={{ layout: swap.layout }} setDoc={(d) => setSwap({ ...swap, layout: d.layout })} data={reg.data} ctx={ctx} roles={reg.roles} />
        </div>
      )}
    </section>
  );
}

// ===================== Roles =====================
function RolesTab({ reg, reload, goPages }) {
  const { toast, modal } = useUI();
  const [f, setF] = useState({ key: '', label: '' });
  const create = async (e) => {
    e.preventDefault();
    try { await api.post('/admin/ui/roles', f); toast(`Role "${f.label}" created — assign people to it in Users & Roles`, 'success'); setF({ key: '', label: '' }); reload(); } catch (err) { toast(err.message, 'warn'); }
  };
  const rename = async (r, v) => { if (!v.trim() || v === r.label) return; try { await api.put(`/admin/ui/roles/${r.key}`, { label: v }); toast('Renamed', 'success'); reload(); } catch (e) { toast(e.message, 'warn'); } };
  const del = (r) => modal({ title: `Delete role "${r.label}"?`, body: <p>Its pages, tab settings and dashboard are removed. This only works when nobody holds the role.</p>, tone: 'danger',
    actions: [{ label: 'Cancel', onClick: (c) => c() }, { label: 'Delete', cls: 'btn-primary', onClick: async (c) => { c(); try { await api.del(`/admin/ui/roles/${r.key}`); toast('Role deleted', 'success'); reload(); } catch (e) { toast(e.message, 'warn'); } } }] });

  return (
    <section className="clay pad" style={{ display: 'grid', gap: 14 }}>
      <p className="muted small">When a new kind of user joins the college (library, hostel, accounts, placement cell…) add a role here, then design its dashboard and tabs. New roles start with Home, Messages, Notice Board and Personal Information; everything else comes from the pages you build for them.</p>
      <div className="tbl-wrap"><table className="tbl cards"><thead><tr><th>Key</th><th>Name</th><th>Type</th><th /></tr></thead><tbody>
        {reg.roles.map((r) => (
          <tr key={r.key}><td data-l="Key" className="mono">{r.key}</td>
            <td data-l="Name"><div className="input-wrap"><input defaultValue={r.label} onBlur={(e) => rename(r, e.target.value)} aria-label={`Name of ${r.key}`} /></div></td>
            <td data-l="Type">{r.builtin ? <span className="chip">Built-in</span> : <span className="chip chip-green">Custom</span>}</td>
            <td><div className="row gap">{!r.builtin && <button className="btn btn-sm" onClick={goPages(r.key)}>Design dashboard</button>}{!r.builtin && <button className="btn btn-sm" onClick={() => del(r)}>Delete</button>}</div></td></tr>
        ))}</tbody></table></div>
      <form className="row gap" onSubmit={create} style={{ alignItems: 'end' }}>
        <label className="field"><span>New role key (a-z, 0-9)</span><div className="input-wrap"><input value={f.key} onChange={(e) => setF({ ...f, key: e.target.value.toLowerCase().replace(/[^a-z0-9]/g, '') })} placeholder="librarian" required /></div></label>
        <label className="field grow" style={{ minWidth: 200 }}><span>Display name</span><div className="input-wrap"><input value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder="Librarian" required /></div></label>
        <button className="btn btn-primary"><Icon name="sparkles" /> Add role</button>
      </form>
    </section>
  );
}

// ===================== Submissions =====================
function SubsTab({ reg, pages }) {
  const { toast } = useUI();
  const targets = [...pages.map((p) => [`page:${p.slug}`, p.title]), ...reg.roles.map((r) => [`home:${r.key}`, `Home dashboard — ${r.label}`])];
  const [target, setTarget] = useState(targets[0]?.[0] || '');
  const [rows, setRows] = useState(null);
  useEffect(() => { if (target) api.get(`/admin/ui/submissions?target=${encodeURIComponent(target)}`).then((d) => setRows(d.submissions)).catch((e) => toast(e.message, 'warn')); }, [target]); // eslint-disable-line react-hooks/exhaustive-deps
  const keys = useMemo(() => [...new Set((rows || []).flatMap((r) => Object.keys(r.data)))], [rows]);
  const cell = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? (v.name || v.path) : Array.isArray(v) ? v.join(', ') : typeof v === 'string' ? v.replace(/<[^>]+>/g, ' ').trim() : String(v ?? ''));
  const table = rows && { title: `Submissions - ${target}`, columns: ['When', 'ID', 'Name', ...keys], rows: rows.map((r) => [new Date(r.at).toLocaleString(), r.regId, r.name, ...keys.map((k) => cell(r.data[k]))]) };
  return (
    <section className="clay pad" style={{ display: 'grid', gap: 12 }}>
      <div className="row gap"><label className="field" style={{ minWidth: 260 }}><span>Form</span><div className="input-wrap"><select style={sel0} value={target} onChange={(e) => setTarget(e.target.value)}>{targets.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div></label>
        <span className="grow" />{table && <><button className="btn btn-sm" onClick={() => exportTable(table, 'xlsx')}><Icon name="download" /> Excel</button><button className="btn btn-sm" onClick={() => exportTable(table, 'csv')}><Icon name="download" /> CSV</button><button className="btn btn-sm" onClick={() => exportTable(table, 'pdf')}><Icon name="download" /> PDF</button></>}</div>
      {!rows ? <Loader inline label="Loading…" /> : !rows.length ? <p className="muted">No submissions yet. Add input fields and a Submit button to a page to collect data.</p> : (
        <div className="tbl-wrap"><table className="tbl"><thead><tr><th>When</th><th>ID</th><th>Name</th>{keys.map((k) => <th key={k}>{k}</th>)}</tr></thead>
          <tbody>{rows.slice(0, 200).map((r) => <tr key={r.id}><td>{new Date(r.at).toLocaleString()}</td><td className="mono">{r.regId}</td><td>{r.name}</td>{keys.map((k) => <td key={k}>{cell(r.data[k])}</td>)}</tr>)}</tbody></table></div>
      )}
    </section>
  );
}

// ===================== shell =====================
export default function Builder() {
  const { toast } = useUI();
  const { reload: reloadUI } = useUIConfig();
  const [tab, setTab] = useState('pages');
  const tabFrom = useRef(0); // index of the tab we came from: the panel slides in from the side the new tab is on
  const [reg, setReg] = useState(null);
  const [pages, setPages] = useState([]);
  const [roleFilter, setRoleFilter] = useState('');
  const [analytics, setAnalytics] = useState(null);
  const [stats, setStats] = useState(null);

  const loadReg = useCallback(() => api.get('/admin/ui/registry').then(setReg).catch((e) => toast(e.message, 'warn')), []); // eslint-disable-line react-hooks/exhaustive-deps
  const loadPages = useCallback(() => api.get('/admin/ui/pages').then((d) => setPages(d.pages)).catch(() => {}), []);
  useEffect(() => { loadReg(); loadPages(); api.get('/analytics/overview').then(setAnalytics).catch(() => {}); api.get('/analytics/stats').then(setStats).catch(() => {}); }, [loadReg, loadPages]);

  if (!reg) return <div className="page"><Loader label="Loading builder…" /></div>;
  return (
    <div className="page">
      <header className="page-head"><div><span className="eyebrow">Admin</span><h1 className="display">UI Builder</h1><p className="muted">Create tabs, design screens by drag and drop, control every tab and screen component per role, and add new roles.</p></div></header>
      <div className="seg" role="tablist" style={{ flexWrap: 'wrap' }}>{TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => { tabFrom.current = TABS.findIndex(([x]) => x === tab); setTab(k); }}>{l}</button>)}</div>
      <div className="pane-in" key={tab} style={{ '--dx': `${(TABS.findIndex(([k]) => k === tab) - tabFrom.current) >= 0 ? 22 : -22}px` }}>
        {tab === 'pages' && <PagesTab reg={reg} roleFilter={roleFilter} setRoleFilter={setRoleFilter} analytics={analytics} stats={stats} pages={pages} reloadPages={loadPages} reloadUI={reloadUI} />}
        {tab === 'nav' && <NavTab reg={reg} roles={reg.roles} pages={pages} reloadUI={reloadUI} />}
        {tab === 'blocks' && <BlocksTab reg={reg} reloadUI={reloadUI} analytics={analytics} stats={stats} />}
        {tab === 'roles' && <RolesTab reg={reg} reload={() => { loadReg(); }} goPages={(key) => () => { setRoleFilter(key); setTab('pages'); }} />}
        {tab === 'subs' && <SubsTab reg={reg} pages={pages} />}
      </div>
    </div>
  );
}
