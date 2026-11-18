const Setting = require('../models/Setting');

// The college-wide proctoring rules the admin sets in Global Parameters, and whether one quiz is proctored.
//   perQuiz   : faculty may switch proctoring on or off for each quiz (otherwise every quiz follows `default`)
//   default   : proctored or not, for every quiz when perQuiz is off, and the starting choice of a new quiz when it is on
//   cameraRequired : a proctored quiz cannot be started without the camera (otherwise it can, and the missing camera is recorded)
//   maxCaptures    : photos kept per attempt (0 = none); pingSec : how often the open exam page says it is still there
async function policy(tenantId) {
  const s = await Setting.all(tenantId);
  return {
    fullscreen: s.proctor_fullscreen, blockCopy: s.proctor_block_copy, perQuiz: !!s.proctor_per_quiz, default: !!s.proctor_default, cameraRequired: !!s.proctor_camera_required, maxCaptures: s.proctor_captures_max,
    pingSec: Math.max(2, Math.min(s.exam_ping_seconds, Math.floor(s.exam_away_seconds / 3))), // never slower than a third of the away limit, or a quiet page could be counted as away
  };
}
const isProctored = (p, test) => (p.perQuiz ? test.proctored === undefined || test.proctored === null || !!Number(test.proctored) : p.default);

module.exports = { policy, isProctored };
