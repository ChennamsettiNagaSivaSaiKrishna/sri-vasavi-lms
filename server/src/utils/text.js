const sanitizeHtml = require('sanitize-html');

// Free text typed by staff (notice titles, message subjects and bodies) is stored as plain text: any markup is
// stripped on write, so every consumer (web, e-mail, PDF export) can show it without escaping rules.
const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const plain = (s) => sanitizeHtml(String(s ?? ''), { allowedTags: [], allowedAttributes: {} }).replace(/&(amp|lt|gt|quot|#39);/g, (m) => ENTITIES[m]).trim();

module.exports = { plain };
