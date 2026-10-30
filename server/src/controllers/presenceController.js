const svc = require('../services/attendanceService');
const { wrap } = require('../utils/errors');

exports.ping = wrap(async (req, res) => res.json(await svc.ping(req.user)));
