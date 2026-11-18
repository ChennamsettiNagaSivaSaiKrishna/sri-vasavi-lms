// The three ways a quiz can be proctored, in the order faculty see them. Used by the admin's Global Parameters (which of them faculty are offered) and by the quiz form.
export const MODE_ORDER = ['off', 'warn', 'full'];
export const MODES = {
  off: {
    label: 'No proctoring',
    what: 'The camera is not used.',
    bullets: ['No camera, no face checks, no photos', 'Tab switches still count: 3 submit the exam'],
  },
  warn: {
    label: 'Warnings only',
    what: 'Students are warned on screen when they look away, leave the seat or a second person appears. Nothing about their face is kept.',
    bullets: ['The camera stays on and the face checks run on the student\'s device', 'No face flags and no photos are saved', 'Tab switches still count: 3 submit the exam'],
  },
  full: {
    label: 'Full proctoring',
    what: 'Warnings plus records for you to review afterwards.',
    bullets: ['Face flags, a timeline and photos are saved', 'Tab switches count: 3 submit the exam', 'A risk level appears in Proctoring Review'],
  },
};
// the allow-switch each mode has in the admin's settings
export const ALLOW_KEY = { off: 'proctorAllowOff', warn: 'proctorAllowWarn', full: 'proctorAllowFull' };
