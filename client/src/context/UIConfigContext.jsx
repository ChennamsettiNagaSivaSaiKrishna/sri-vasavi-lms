import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../api/client.js';
import { useAuth } from './AuthContext.jsx';
import { ROLE_LABEL } from '../utils/roles.js';
import { WidgetGrid, FilterProvider } from '../components/widgets.jsx';
import { widthCss } from '../utils/widgetLayout.js';

const Ctx = createContext({ ui: null, isHidden: () => false, layoutOf: () => null, reload: () => {} });
export const useUIConfig = () => useContext(Ctx);

// Admin-controlled shape of the app for the signed-in role: tab overrides, hidden / re-ordered / resized / replaced screen components, custom pages, role names.
export function UIConfigProvider({ children }) {
  const { user } = useAuth();
  const [ui, setUi] = useState(null);

  const reload = useCallback(() => {
    if (!user) { setUi(null); return Promise.resolve(); }
    return api.get('/ui/config').then((c) => { Object.assign(ROLE_LABEL, c.roleLabels); setUi(c); }).catch(() => setUi({ nav: [], hiddenBlocks: [], blockLayout: [], pages: [], roleLabels: {} }));
  }, [user?.id, user?.activeRole]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { reload(); }, [reload]);

  const value = useMemo(() => {
    const hidden = new Set(ui?.hiddenBlocks || []);
    const layouts = new Map((ui?.blockLayout || []).map((b) => [b.key, b]));
    return { ui, isHidden: (k) => hidden.has(k), layoutOf: (k) => layouts.get(k) || null, reload };
  }, [ui, reload]);
  // Hold the first paint until the config arrives so hidden parts never flash.
  if (user && !ui) return null;
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// <Block id="ach.heatmap">…</Block> renders its children unless the admin hid that screen component for this role.
// When the admin re-ordered, resized or replaced it, the block gets a wrapper carrying that order / fluid width / replacement widgets.
export function Block({ id, children }) {
  const { isHidden, layoutOf } = useUIConfig();
  const { user } = useAuth();
  if (isHidden(id)) return null;
  const o = layoutOf(id);
  if (!o || (o.position == null && !o.size && !o.layout)) return children;
  const style = { minWidth: 0 };
  if (o.position != null) style.order = o.position;
  if (o.size) { style.width = widthCss({ size: o.size }); style.flex = '0 1 auto'; }
  return (
    <div className="blk w" style={style} data-block={id}>
      {o.layout ? <FilterProvider><WidgetGrid widgets={o.layout} ctx={{ user, analytics: null }} /></FilterProvider> : children}
    </div>
  );
}
