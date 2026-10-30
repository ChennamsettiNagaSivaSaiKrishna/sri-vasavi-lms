const ui = require('../services/uiService');
const reg = require('../config/uiRegistry');
const schema = require('../services/widgetSchema');
const { wrap, bad } = require('../utils/errors');

// signed-in clients
exports.config = wrap(async (req, res) => res.json(await ui.config(req.user)));
exports.page = wrap(async (req, res) => res.json(await ui.pageForUser(req.user, req.params.slug)));
exports.submit = wrap(async (req, res) => res.status(201).json(await ui.submit(req.user, req.body && req.body.target, req.body && req.body.data)));
exports.upload = wrap(async (req, res) => res.status(201).json(await ui.upload(req.user, req.body, decodeURIComponent(req.headers['x-file-name'] || 'file'))));

// admin
exports.registry = wrap(async (req, res) => res.json({
  navItems: reg.NAV_ITEMS, blocks: reg.BLOCKS, icons: reg.ICONS, roles: await ui.roles(req.user.tenantId),
  data: { metrics: schema.METRICS, tables: schema.TABLES, charts: schema.CHARTS, pies: schema.PIES, models: schema.MODELS },
}));
exports.createRole = wrap(async (req, res) => res.status(201).json(await ui.createRole(req.user.tenantId, req.body || {})));
exports.renameRole = wrap(async (req, res) => { await ui.renameRole(req.user.tenantId, req.params.key, req.body && req.body.label); res.json({ ok: true }); });
exports.deleteRole = wrap(async (req, res) => { await ui.deleteRole(req.user.tenantId, req.params.key); res.json({ ok: true }); });

exports.pages = wrap(async (req, res) => res.json({ pages: await ui.listPages(req.user.tenantId) }));
exports.getPage = wrap(async (req, res) => res.json({ page: await ui.getPageAdmin(req.user.tenantId, Number(req.params.id)) }));
exports.createPage = wrap(async (req, res) => res.status(201).json(await ui.createPage(req.user.tenantId, req.body || {})));
exports.updatePage = wrap(async (req, res) => res.json(await ui.updatePage(req.user.tenantId, Number(req.params.id), req.body || {})));
exports.deletePage = wrap(async (req, res) => { await ui.deletePage(req.user.tenantId, Number(req.params.id)); res.json({ ok: true }); });

exports.getNav = wrap(async (req, res) => res.json({ items: await ui.navOverrides(req.user.tenantId, req.params.role) }));
exports.putNav = wrap(async (req, res) => { await ui.saveNav(req.user.tenantId, req.params.role, req.body && req.body.items); res.json({ ok: true }); });
exports.getBlocks = wrap(async (req, res) => res.json({ hidden: await ui.hiddenBlocks(req.user.tenantId, req.params.role) }));
exports.putBlocks = wrap(async (req, res) => { await ui.saveBlocks(req.user.tenantId, req.params.role, req.body && req.body.hidden); res.json({ ok: true }); });

exports.getBlockLayout = wrap(async (req, res) => res.json({ items: await ui.blockLayout(req.user.tenantId, req.params.role) }));
exports.putBlockLayout = wrap(async (req, res) => { await ui.saveBlockLayout(req.user.tenantId, req.params.role, req.body && req.body.items); res.json({ ok: true }); });

exports.submissions = wrap(async (req, res) => res.json(await ui.submissions(req.user.tenantId, req.query.target)));
exports.file = wrap(async (req, res) => { if (!req.params.file) throw bad('file required', 'validation'); res.sendFile(ui.uploadPath(`uploads/${req.params.file}`)); });
