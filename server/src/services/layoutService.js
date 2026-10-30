const db = require('../config/db');
const { bad } = require('../utils/errors');

const schema = require('./widgetSchema');
const uiService = require('./uiService');

const get = async (tenantId, role) => {
  const r = await db.one('SELECT layout FROM ui_layouts WHERE tenant_id = ? AND role = ?', [tenantId, role]);
  if (!r) return null;
  return typeof r.layout === 'string' ? JSON.parse(r.layout) : r.layout;
};

async function save(tenantId, role, widgets) {
  if (!(await uiService.roleKeys(tenantId)).includes(role)) throw bad('Unknown role', 'validation');
  const clean = schema.layout(widgets);
  await db.query('INSERT INTO ui_layouts (tenant_id, role, layout) VALUES (?,?,?) ON DUPLICATE KEY UPDATE layout = VALUES(layout)', [tenantId, role, JSON.stringify(clean)]);
  return { widgets: clean };
}
const reset = (tenantId, role) => db.query('DELETE FROM ui_layouts WHERE tenant_id = ? AND role = ?', [tenantId, role]);

module.exports = { get, save, reset, METRICS: schema.METRICS, TABLES: schema.TABLES, CHARTS: schema.CHARTS, MODELS: schema.MODELS };
