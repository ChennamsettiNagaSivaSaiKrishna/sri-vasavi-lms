// Universal export: any { title, columns, rows } table can be downloaded as CSV, Excel or PDF (generated in the browser).
import { loadXLSX } from './xlsx.js';

const loadScript = (src) => new Promise((res, rej) => {
  if ([...document.scripts].some((s) => s.src === src)) { res(); return; }
  const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s);
});

let pdfLib;
async function loadPdf() {
  pdfLib ||= (async () => {
    await loadScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js');
    await loadScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js');
    return window.jspdf.jsPDF;
  })();
  return pdfLib;
}

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'report';
const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;

function save(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}

export async function exportTable({ title, columns, rows }, format) {
  const base = `${slug(title)}-${new Date().toISOString().slice(0, 10)}`;
  if (format === 'csv') {
    save(new Blob(['﻿' + [columns, ...rows].map((r) => r.map(csvCell).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' }), `${base}.csv`);
  } else if (format === 'xlsx') {
    const XLSX = await loadXLSX();
    const ws = XLSX.utils.aoa_to_sheet([columns, ...rows]);
    ws['!cols'] = columns.map((c, i) => ({ wch: Math.min(40, Math.max(String(c).length, ...rows.slice(0, 200).map((r) => String(r[i] ?? '').length)) + 2) }));
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Report'); XLSX.writeFile(wb, `${base}.xlsx`);
  } else if (format === 'pdf') {
    const JsPDF = await loadPdf();
    const doc = new JsPDF({ orientation: columns.length > 6 ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
    doc.setFontSize(15); doc.text('Sri Vasavi Engineering College', 40, 40);
    doc.setFontSize(11); doc.text(`${title}  ·  generated ${new Date().toLocaleString()}`, 40, 58);
    doc.autoTable({ head: [columns], body: rows.map((r) => r.map((v) => String(v ?? ''))), startY: 72, styles: { fontSize: 8, cellPadding: 3 }, headStyles: { fillColor: [75, 60, 196] }, margin: { left: 40, right: 40 } });
    doc.save(`${base}.pdf`);
  }
}
