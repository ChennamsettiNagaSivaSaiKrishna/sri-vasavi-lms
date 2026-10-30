// An avatar is either one of the four preset names or a 3D clay character code:
//   3d.<skin 0-5>.<hair style>.<hair colour 0-5>.<mouth>.<glasses>.<outfit 0-5>.<background 0-4>     e.g. 3d.1.side.1.smile.none.0.1
// The client (client/src/utils/avatar3d.js) draws it; the server only checks that the code is well formed.
const PRESETS = ['scholar', 'engineer', 'scientist', 'coder'];
const CODE = /^3d\.[0-5]\.(short|side|long|bun|curly|buzz)\.[0-5]\.(smile|grin|calm)\.(none|round|square)\.[0-5]\.[0-4]$/;

const isAvatar = (v) => typeof v === 'string' && (PRESETS.includes(v) || CODE.test(v));

module.exports = { PRESETS, isAvatar };
