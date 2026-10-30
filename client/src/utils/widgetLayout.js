// Fluid sizing shared by the live renderer and the builder canvas.
// A widget is never stored with a pixel width: it keeps a preferred share of its container (percent) plus optional min/max pixels,
// and renders as width: clamp(min, share, max). Legacy 12-column `span` values map onto the same formula.
export const legacyPct = (w) => ((w.span || ({ half: 6, third: 4, full: 12 }[w.width]) || 12) / 12) * 100;
export const prefPct = (w) => (w.size && Number(w.size.pref) > 0 ? Number(w.size.pref) : legacyPct(w));

export function widthCss(w) {
  const pref = prefPct(w), min = w.size?.min ? `${w.size.min}px` : '0px', max = w.size?.max ? `${w.size.max}px` : '100%';
  const base = pref >= 99.5 ? '100%' : `calc(${pref.toFixed(2)}% - ${(1 - pref / 100).toFixed(3)} * var(--wg, 18px))`;
  return pref >= 99.5 && !w.size?.min && !w.size?.max ? '100%' : `clamp(${min}, ${base}, ${max})`;
}

// Style for a widget cell depending on the layout of its parent list.
export function cellStyle(w, parentKind, extra) {
  const s = { minWidth: 0, ...extra };
  if (parentKind === 'grid') return s; // auto-fit grid: the track decides the width
  if (parentKind === 'flex-row' || parentKind === 'flex-col') {
    if (w.size) { s.width = widthCss(w); s.flex = '0 1 auto'; } else if (parentKind === 'flex-row') s.flex = '1 1 160px'; else s.width = '100%';
    return s;
  }
  s.width = widthCss(w);
  return s;
}

// Resolve {{ filters.key }} templates in a string against the current filter state.
export const fill = (str, filters) => String(str ?? '').replace(/\{\{\s*filters\.(\w+)\s*\}\}/g, (_, k) => { const v = filters[k]; return v == null ? '' : Array.isArray(v) ? v.join(',') : typeof v === 'object' ? [v.from, v.to].filter(Boolean).join(',') : String(v); });
