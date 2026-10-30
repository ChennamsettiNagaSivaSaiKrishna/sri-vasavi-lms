// 3D clay avatar settings and their saved form. No three.js here, so any screen can parse a code without loading the 3D chunk.
//   3d.<skin>.<hair style>.<hair colour>.<mouth>.<glasses>.<outfit>.<background>      e.g. 3d.1.side.1.smile.none.0.1
// The server checks the same shape (server/src/utils/avatar.js).
export const SKINS = ['#f7d3b5', '#eab98f', '#d39a6c', '#b57a4e', '#8d5a3a', '#5e3a24'];
export const HAIR_COLORS = ['#2b1d17', '#5a3825', '#a0642c', '#d9a441', '#c2456f', '#6a54e0'];
export const OUTFITS = ['#6a54e0', '#e2703a', '#2a9d8f', '#c2456f', '#3a66c4', '#2a2140'];
export const BACKGROUNDS = [['#ffe3bd', '#f6b26b'], ['#d9d2ff', '#8e7cf0'], ['#c9f2e8', '#5cc6b5'], ['#ffd9e5', '#ef8fb1'], ['#d6e6ff', '#7fb1f5']];
export const HAIR_STYLES = [['short', 'Short'], ['side', 'Side sweep'], ['long', 'Long'], ['bun', 'Bun'], ['curly', 'Curly'], ['buzz', 'Buzz cut']];
export const MOUTHS = [['smile', 'Smile'], ['grin', 'Grin'], ['calm', 'Calm']];
export const GLASSES = [['none', 'None'], ['round', 'Round'], ['square', 'Square']];

export const DEFAULT_3D = { skin: 1, hairStyle: 'side', hair: 1, mouth: 'smile', glasses: 'none', outfit: 0, bg: 1 };

const CODE = /^3d\.([0-5])\.(short|side|long|bun|curly|buzz)\.([0-5])\.(smile|grin|calm)\.(none|round|square)\.([0-5])\.([0-4])$/;

export const is3d = (v) => typeof v === 'string' && CODE.test(v);

export const encode3d = (c) => `3d.${c.skin}.${c.hairStyle}.${c.hair}.${c.mouth}.${c.glasses}.${c.outfit}.${c.bg}`;

export function decode3d(code) {
  const m = CODE.exec(code || '');
  return m ? { skin: +m[1], hairStyle: m[2], hair: +m[3], mouth: m[4], glasses: m[5], outfit: +m[6], bg: +m[7] } : null;
}

export const backgroundCss = (i) => `linear-gradient(150deg, ${BACKGROUNDS[i][0]}, ${BACKGROUNDS[i][1]})`;

export function randomCharacter() {
  const p = (a) => Math.floor(Math.random() * a.length);
  return { skin: p(SKINS), hairStyle: HAIR_STYLES[p(HAIR_STYLES)][0], hair: p(HAIR_COLORS), mouth: MOUTHS[p(MOUTHS)][0], glasses: GLASSES[p(GLASSES)][0], outfit: p(OUTFITS), bg: p(BACKGROUNDS) };
}
