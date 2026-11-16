// Small writers for .xlsx and .docx files, built on fflate (zip) only. They exist because the spreadsheet library the app uses for reading and plain
// exports cannot colour cells or freeze rows, and it has no Word output. Nothing here talks to a server or loads anything from another website.
import { zipSync, strToU8 } from 'fflate';

// text for XML: the five special characters escaped, characters XML forbids dropped
const esc = (v) => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const colName = (i) => { let s = ''; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };

// ======================================================================= .xlsx
// A style is { bold, italic, size, color, fill, align, valign, wrap, border, numFmt } (colours as RRGGBB). Cells are a value, or { v, s } with s a style.
export const XL = {
  title: { bold: true, size: 15 },
  sub: { color: '666666', italic: true },
  head: { bold: true, color: 'FFFFFF', fill: '217346', align: 'center', valign: 'center', border: true, wrap: true },
  headL: { bold: true, color: 'FFFFFF', fill: '217346', align: 'left', valign: 'center', border: true, wrap: true },
  key: { bold: true, fill: 'FFF2CC', align: 'center', border: true },
  keyL: { bold: true, fill: 'FFF2CC', align: 'left', border: true },
  ok: { bold: true, color: '006100', fill: 'C6EFCE', align: 'center', border: true },
  no: { bold: true, color: '9C0006', fill: 'FFC7CE', align: 'center', border: true },
  na: { color: '888888', fill: 'EEEEEE', align: 'center', border: true },
  sum: { bold: true, fill: 'DDEBF7', align: 'center', border: true },
  pct: { bold: true, fill: 'DDEBF7', align: 'center', border: true, numFmt: '0.0"%"' },
  warn: { bold: true, color: '7A5B00', fill: 'FFEB9C', align: 'center', border: true },
  cell: { align: 'center', border: true },
  cellL: { align: 'left', border: true },
  wrap: { align: 'left', valign: 'top', wrap: true, border: true },
  fixed: { bold: true, fill: 'F3F6F3', align: 'left', border: true },
  note: { italic: true, color: '666666' },
  label: { bold: true },
};

function styleBook() {
  const fonts = ['<font><sz val="11"/><name val="Calibri"/><family val="2"/></font>'];
  const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  const borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>',
    '<border>' + ['left', 'right', 'top', 'bottom'].map((s) => `<${s} style="thin"><color rgb="FFBFC8BF"/></${s}>`).join('') + '<diagonal/></border>'];
  const numFmts = [];
  const xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  const seen = new Map([['{}', 0]]);
  const idOf = (list, xml) => { let i = list.indexOf(xml); if (i < 0) { i = list.length; list.push(xml); } return i; };
  const get = (st) => {
    if (!st) return 0;
    const key = JSON.stringify(st);
    if (seen.has(key)) return seen.get(key);
    const font = idOf(fonts, `<font>${st.bold ? '<b/>' : ''}${st.italic ? '<i/>' : ''}<sz val="${st.size || 11}"/>${st.color ? `<color rgb="FF${st.color}"/>` : ''}<name val="Calibri"/><family val="2"/></font>`);
    const fill = st.fill ? idOf(fills, `<fill><patternFill patternType="solid"><fgColor rgb="FF${st.fill}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
    let nf = 0;
    if (st.numFmt) { let k = numFmts.indexOf(st.numFmt); if (k < 0) { k = numFmts.length; numFmts.push(st.numFmt); } nf = 164 + k; }
    const al = (st.align || st.valign || st.wrap) ? `<alignment${st.align ? ` horizontal="${st.align}"` : ''}${st.valign ? ` vertical="${st.valign}"` : ''}${st.wrap ? ' wrapText="1"' : ''}/>` : '';
    xfs.push(`<xf numFmtId="${nf}" fontId="${font}" fillId="${fill}" borderId="${st.border ? 1 : 0}" xfId="0" applyFont="1" applyFill="1" applyBorder="1"${nf ? ' applyNumberFormat="1"' : ''}${al ? ' applyAlignment="1">' + al + '</xf>' : '/>'}`);
    seen.set(key, xfs.length - 1);
    return xfs.length - 1;
  };
  const xml = () => `${XML}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${numFmts.length ? `<numFmts count="${numFmts.length}">${numFmts.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(f)}"/>`).join('')}</numFmts>` : ''}`
    + `<fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills><borders count="${borders.length}">${borders.join('')}</borders>`
    + `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>`
    + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  return { get, xml };
}

const sheetName = (n, i) => String(n || `Sheet${i + 1}`).replace(/[\[\]:*?/\\]/g, ' ').trim().slice(0, 31) || `Sheet${i + 1}`;

// sheets: [{ name, cols: [width, ...], rows: [[cell, ...], ...], freeze: { rows, cols }, merges: ['A1:F1'], heights: { rowIndex: points }, landscape }]
export function buildXlsx(sheets) {
  const book = styleBook();
  const sheetXml = sheets.map((sh) => {
    const rows = sh.rows.map((row, r) => {
      const h = sh.heights && sh.heights[r];
      const cells = row.map((cell, c) => {
        const ref = colName(c) + (r + 1);
        const obj = cell !== null && typeof cell === 'object' ? cell : { v: cell };
        const s = book.get(obj.s);
        const sa = s ? ` s="${s}"` : '';
        if (obj.v === null || obj.v === undefined || obj.v === '') return s ? `<c r="${ref}"${sa}/>` : '';
        if (typeof obj.v === 'number' && Number.isFinite(obj.v)) return `<c r="${ref}"${sa}><v>${obj.v}</v></c>`;
        return `<c r="${ref}"${sa} t="inlineStr"><is><t xml:space="preserve">${esc(obj.v)}</t></is></c>`;
      }).join('');
      return `<row r="${r + 1}"${h ? ` ht="${h}" customHeight="1"` : ''}>${cells}</row>`;
    }).join('');
    const fr = sh.freeze ? sh.freeze.rows || 0 : 0, fc = sh.freeze ? sh.freeze.cols || 0 : 0;
    let view = '<sheetView workbookViewId="0"/>';
    if (fr || fc) {
      const tl = colName(fc) + (fr + 1);
      const pane = fr && fc ? 'bottomRight' : fr ? 'bottomLeft' : 'topRight';
      view = `<sheetView workbookViewId="0"><pane${fc ? ` xSplit="${fc}"` : ''}${fr ? ` ySplit="${fr}"` : ''} topLeftCell="${tl}" activePane="${pane}" state="frozen"/>`
        + (fr && fc ? '<selection pane="topRight"/><selection pane="bottomLeft"/>' : '') + `<selection pane="${pane}" activeCell="${tl}" sqref="${tl}"/></sheetView>`;
    }
    const cols = (sh.cols || []).map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
    const merges = (sh.merges || []).length ? `<mergeCells count="${sh.merges.length}">${sh.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '';
    return `${XML}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews>${view}</sheetViews><sheetFormatPr defaultRowHeight="15"/>${cols ? `<cols>${cols}</cols>` : ''}<sheetData>${rows}</sheetData>${merges}`
      + `<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup orientation="${sh.landscape === false ? 'portrait' : 'landscape'}"/></worksheet>`;
  });
  const files = {
    '[Content_Types].xml': strToU8(`${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>`
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
      + sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')
      + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'),
    '_rels/.rels': strToU8(`${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': strToU8(`${XML}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>`
      + sheets.map((s, i) => `<sheet name="${esc(sheetName(s.name, i))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8(`${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
      + sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')
      + `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    'xl/styles.xml': strToU8(book.xml()),
  };
  sheetXml.forEach((x, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(x); });
  return zipSync(files, { level: 6 });
}

// ======================================================================= .docx
// blocks: { type: 'p', runs: [{ t, b, i, color, size }], after } | { type: 'table', weights: [..], header: [rows], rows: [[cell, ...]] } | { type: 'break' }
// A table cell is a string or { t, fill, color, b, align }. `header` rows repeat at the top of every page.
const run = (r) => `<w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>${r.b ? '<w:b/>' : ''}${r.i ? '<w:i/>' : ''}${r.color ? `<w:color w:val="${r.color}"/>` : ''}<w:sz w:val="${Math.round((r.size || 10.5) * 2)}"/></w:rPr><w:t xml:space="preserve">${esc(r.t)}</w:t></w:r>`;
const para = (runs, o = {}) => `<w:p><w:pPr><w:spacing w:before="${o.before ?? 0}" w:after="${o.after ?? 80}"/>${o.align ? `<w:jc w:val="${o.align}"/>` : ''}</w:pPr>${runs.map(run).join('')}</w:p>`;
const cellXml = (c, w, base = {}, span = 1) => {
  const o = typeof c === 'object' && c !== null ? c : { t: c };
  const lines = String(o.t ?? '').split('\n');
  return `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}${o.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${o.fill}"/>` : ''}</w:tcPr>`
    + lines.map((ln) => para([{ t: ln, b: o.b ?? base.b, i: o.i, color: o.color ?? base.color, size: o.size || base.size || 9 }], { after: 20, before: 20, align: o.align || base.align })).join('') + '</w:tc>';
};

export function buildDocx({ landscape = false, blocks }) {
  const pageW = landscape ? 16838 : 11906, pageH = landscape ? 11906 : 16838, margin = 720, usable = pageW - margin * 2;
  const body = blocks.map((b) => {
    if (b.type === 'p') return para(b.runs, { after: b.after, before: b.before, align: b.align });
    if (b.type === 'break') return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
    const total = b.weights.reduce((n, w) => n + w, 0);
    const widths = b.weights.map((w) => Math.floor((w / total) * usable));
    const border = (n) => `<w:${n} w:val="single" w:sz="4" w:space="0" w:color="BFC8BF"/>`;
    const row = (cells, header, base) => { let at = 0; return `<w:tr><w:trPr><w:cantSplit/>${header ? '<w:tblHeader/>' : ''}</w:trPr>${cells.map((c) => { const span = (c && c.span) || 1; const w = widths.slice(at, at + span).reduce((a, x) => a + x, 0); at += span; return cellXml(c, w, base, span); }).join('')}</w:tr>`; };
    return `<w:tbl><w:tblPr><w:tblW w:w="${usable}" w:type="dxa"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(border).join('')}</w:tblBorders><w:tblLayout w:type="fixed"/>`
      + `<w:tblCellMar><w:top w:w="30" w:type="dxa"/><w:left w:w="70" w:type="dxa"/><w:bottom w:w="30" w:type="dxa"/><w:right w:w="70" w:type="dxa"/></w:tblCellMar></w:tblPr>`
      + `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`
      + (b.header || []).map((r) => row(r, true, { b: true })).join('') + b.rows.map((r) => row(r, false, {})).join('') + '</w:tbl>' + para([{ t: '' }], { after: 60 });
  }).join('');
  const doc = `${XML}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="${pageW}" w:h="${pageH}"${landscape ? ' w:orient="landscape"' : ''}/>`
    + `<w:pgMar w:top="${margin}" w:right="${margin}" w:bottom="${margin}" w:left="${margin}" w:header="360" w:footer="360" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  return zipSync({
    '[Content_Types].xml': strToU8(`${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>`
      + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>'),
    '_rels/.rels': strToU8(`${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/_rels/document.xml.rels': strToU8(`${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    'word/styles.xml': strToU8(`${XML}<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="21"/></w:rPr></w:rPrDefault></w:docDefaults></w:styles>`),
    'word/document.xml': strToU8(doc),
  }, { level: 6 });
}

export const MIME = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf',
};
