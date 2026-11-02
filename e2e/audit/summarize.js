// Prints the problems found by audit/responsive.js, grouped.
const r = require('./out/report.json');
console.log('pages', r.length);
const bad = (f) => r.filter(f);
console.log('\nHORIZONTAL OVERFLOW:'); bad((x) => x.docOverflow > 0).forEach((x) => console.log(' ', x.role, x.size, x.route, `+${x.docOverflow}px`, x.wide.join(', ')));
console.log('\nELEMENTS PAST THE EDGE:'); bad((x) => x.wideCount > 0).forEach((x) => console.log(' ', x.role, x.size, x.route, x.wideCount, x.wide.slice(0, 3).join(', ')));
console.log('\nERRORS / BAD TEXT / BROKEN IMAGES:'); bad((x) => (x.errors && x.errors.length) || x.badText || x.brokenImages).forEach((x) => console.log(' ', x.role, x.size, x.route, (x.errors || []).slice(0, 2), x.badText || '', x.brokenImages || ''));
const agg = (key, filter) => { const m = {}; r.filter(filter).forEach((x) => (x[key] || []).forEach((s) => { const k = s.replace(/"[^"]*"/, '').replace(/\d+x\d+/, '').trim(); m[k] = (m[k] || 0) + 1; })); return Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 12); };
console.log('\nTINY TEXT (<12px) on phones, most common:'); agg('tiny', (x) => x.size.startsWith('phone')).forEach(([k, n]) => console.log(' ', n, k));
console.log('\nSMALL TOUCH TARGETS (<40px) on phones, most common:'); agg('smallTargets', (x) => x.size.startsWith('phone')).forEach(([k, n]) => console.log(' ', n, k));
console.log('\nCLIPPED TEXT:'); bad((x) => x.clippedText && x.clippedText.length).slice(0, 12).forEach((x) => console.log(' ', x.role, x.size, x.route, x.clippedText.join(', ')));
