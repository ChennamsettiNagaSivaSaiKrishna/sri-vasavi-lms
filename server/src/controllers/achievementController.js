const service = require('../services/achievementService');
const { wrap } = require('../utils/errors');

exports.overview = wrap(async (req, res) => res.json(await service.overview(req.user)));
exports.activity = wrap(async (req, res) => res.json(await service.activity(req.user)));
exports.badgesSeen = wrap(async (req, res) => res.json(await service.badgesSeen(req.user)));
exports.leaderboard = wrap(async (req, res) => res.json(await service.leaderboard(req.user, req.query)));
exports.staffBoard = wrap(async (req, res) => res.json(await require('../services/staffBoardService').staffBoard(req.user, req.query)));
exports.setShowcase = wrap(async (req, res) => res.json(await service.setShowcase(req.user, req.body && req.body.keys)));
