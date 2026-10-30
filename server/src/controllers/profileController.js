const Student = require('../models/Student');
const { wrap, bad, forbidden } = require('../utils/errors');

const MOBILE = /^[6-9]\d{9}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const { isAvatar } = require('../utils/avatar');

exports.get = wrap(async (req, res) => res.json({ user: await Student.summary(req.user.id) }));

// Attendance and the guardian's number belong to students only (an account that holds the student role).
const isStudent = async (id) => (await Student.roles(id)).includes('student');

exports.update = wrap(async (req, res) => {
  const b = req.body || {};
  const student = await isStudent(req.user.id);
  const d = { email: String(b.email || '').trim(), phone: String(b.phone || '').trim(), emergencyName: String(b.emergencyName || '').trim(),
    emergencyPhone: String(b.emergencyPhone || '').trim(), guardianPhone: String(b.guardianPhone || '').trim(), bio: String(b.bio || '').trim() };
  if (!EMAIL.test(d.email) || d.email.length > 160) throw bad('Enter a valid email address', 'validation');
  if (!MOBILE.test(d.phone)) throw bad('Enter a 10-digit Indian mobile number', 'validation');
  if (d.emergencyName.length < 2 || d.emergencyName.length > 120) throw bad('Enter a contact name', 'validation');
  if (!MOBILE.test(d.emergencyPhone)) throw bad('Enter a 10-digit mobile number', 'validation');
  if (student && !MOBILE.test(d.guardianPhone)) throw bad('Enter the guardian\'s 10-digit mobile number', 'validation');
  if (!student) d.guardianPhone = ''; // staff have no guardian on record
  if (d.bio.length > 240) throw bad('Bio is limited to 240 characters', 'validation');
  await Student.updatePersonal(req.user.id, d);
  res.json({ user: await Student.summary(req.user.id) });
});

exports.avatar = wrap(async (req, res) => {
  if (!isAvatar(req.body && req.body.avatar)) throw bad('Unknown avatar', 'validation');
  await Student.updateAvatar(req.user.id, req.body.avatar);
  res.json({ avatar: req.body.avatar });
});

exports.alerts = wrap(async (req, res) => {
  if (!(await isStudent(req.user.id))) throw forbidden('Attendance alerts are for students only', 'students_only');
  const { sms, email, threshold } = req.body || {};
  if (typeof sms !== 'boolean' || typeof email !== 'boolean' || !Number.isInteger(threshold) || threshold < 76 || threshold > 90) throw bad('Invalid alert preferences', 'validation');
  await Student.updateAlerts(req.user.id, { sms, email, threshold });
  res.json({ sms, email, threshold });
});

exports.anonymous = wrap(async (req, res) => {
  if (typeof (req.body && req.body.anonymous) !== 'boolean') throw bad('anonymous must be a boolean', 'validation');
  await Student.setAnonymous(req.user.id, req.body.anonymous);
  res.json({ anonymous: req.body.anonymous });
});
