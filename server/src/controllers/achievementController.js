const service = require('../services/achievementService');
const { wrap } = require('../utils/errors');

exports.overview = wrap(async (req, res) => res.json(await service.overview(req.user)));
exports.activity = wrap(async (req, res) => res.json(await service.activity(req.user)));
exports.leaderboard = wrap(async (req, res) => res.json(await service.leaderboard(req.user)));
