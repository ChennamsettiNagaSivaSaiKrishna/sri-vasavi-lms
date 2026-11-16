import { useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { api } from '../api/client.js';
import { useUI } from '../context/UIContext.jsx';
import { loadXLSX } from '../utils/xlsx.js';
import { exportTable } from '../utils/exporter.js';

const COLS = ['Action', 'ID', 'Unit', 'Topic', 'Video URL', 'Duration (seconds)', 'Notes'];
const STATUS = { create: ['New', 'chip-green'], update: ['Update', 'chip-amber'], skip: ['Skipped', ''], error: ['Error', 'chip-red'] };

// Bulk course outline: download a template (or the course as it is now), fill it in, upload it, check the preview, confirm.
export default function OutlineImport({ courseId, courseTitle, units, onDone }) {
  const { toast } = useUI();
  const file = useRef(null);
  const [rows, setRows] = useState(null);   // rows read from the file
  const [plan, setPlan] = useState(null);   // the server's preview
  const [busy, setBusy] = useState(false);

  const template = (format) => exportTable({ title: 'course-outline-template', columns: COLS, rows: [
    ['add', '', 'Unit 1: Basics', 'Introduction', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 750, 'Optional notes shown under the video'],
    ['add', '', 'Unit 1: Basics', 'Variables', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 600, ''],
  ] }, format);
  const current = (format) => exportTable({ title: `${courseTitle} outline`, columns: COLS, rows: units.flatMap((u) => u.topics.map((t) => {
    const v = t.items.find((i) => i.kind === 'video'), n = t.items.find((i) => i.kind === 'note');
    return ['update', t.id, u.title, t.title, v ? v.src : '', v ? v.duration : '', n ? n.body : ''];
  })) }, format);

  const read = async (f) => {
    setBusy(true); setPlan(null); setRows(null);
    try {
      const XLSX = await loadXLSX();
      const wb = XLSX.read(await f.arrayBuffer());
      const sheet = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: false });
      const pick = (r, ...names) => { const k = Object.keys(r).find((x) => names.includes(x.trim().toLowerCase())); return k ? String(r[k]).trim() : ''; };
      const list = sheet.map((r) => ({ action: pick(r, 'action'), id: pick(r, 'id', 'topic id'), unit: pick(r, 'unit'), topic: pick(r, 'topic'), video: pick(r, 'video url', 'video', 'url', 'link'),
        duration: pick(r, 'duration (seconds)', 'duration', 'seconds'), notes: pick(r, 'notes', 'note') }));
      if (!list.length) throw new Error('The sheet has no rows');
      setRows(list);
      setPlan(await api.post(`/author/courses/${courseId}/import`, { rows: list, apply: false }));
    } catch (e) { toast(e.message || 'Could not read that file', 'warn'); } finally { setBusy(false); if (file.current) file.current.value = ''; }
  };
  const apply = async () => {
    setBusy(true);
    try {
      const out = await api.post(`/author/courses/${courseId}/import`, { rows, apply: true });
      const s = out.summary;
      toast(`${s.create} added, ${s.update} updated, ${s.skip} skipped, ${s.error} with errors`, s.error ? 'warn' : 'success');
      setPlan(null); setRows(null); onDone();
    } catch (e) { toast(e.message, 'warn'); } finally { setBusy(false); }
  };
  const s = plan && plan.summary;
  const work = s ? s.create + s.update : 0;

  return (
    <details className="clay pad">
      <summary><Icon name="upload" /> <b>Bulk upload</b> — build or change this course from CSV / Excel</summary>
      <div style={{ display: 'grid', gap: 12, marginTop: 12 }}>
        <p className="muted small" style={{ margin: 0 }}>
          One row per topic. <b>Action</b>: <code>add</code> (default) creates new topics and skips ones that already exist; <code>update</code> changes an existing topic and keeps anything you leave blank;
          <code> replace</code> overwrites it (blank notes remove the notes). Topics are matched by Unit + Topic name, or by <b>ID</b>. Duration in seconds (750 = 12:30). Nothing is ever deleted, and students&apos; progress is kept.
          New topics in a published course appear to students straight away; a draft course stays hidden until you publish it.
        </p>
        <div className="row gap" style={{ flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-sm" onClick={() => template('csv')}><Icon name="download" /> Template (CSV)</button>
          <button type="button" className="btn btn-sm" onClick={() => template('xlsx')}><Icon name="download" /> Template (Excel)</button>
          <button type="button" className="btn btn-sm" disabled={!units.length} onClick={() => current('csv')}><Icon name="download" /> This course now (CSV)</button>
          <button type="button" className="btn btn-sm" disabled={!units.length} onClick={() => current('xlsx')}><Icon name="download" /> This course now (Excel)</button>
          <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => file.current && file.current.click()}><Icon name="upload" /> {busy ? 'Working…' : 'Choose file'}</button>
          <input ref={file} type="file" hidden accept=".csv,.xlsx,.xls" onChange={(e) => e.target.files[0] && read(e.target.files[0])} />
        </div>

        {plan && (
          <div style={{ display: 'grid', gap: 10 }} className="unfold">
            <div className="row gap" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
              <b>Preview:</b>
              <span className="chip chip-green">{s.create} new</span><span className="chip chip-amber">{s.update} updates</span><span className="chip">{s.skip} skipped</span>
              {s.error > 0 && <span className="chip chip-red">{s.error} errors</span>}
            </div>
            <div className="tbl-wrap" style={{ maxHeight: 340, overflow: 'auto' }}>
              <table className="tbl">
                <thead><tr><th>Row</th><th>Result</th><th>Unit</th><th>Topic</th><th>Note</th></tr></thead>
                <tbody>{plan.rows.map((r) => (
                  <tr key={r.line}><td>{r.line}</td><td><span className={`chip ${STATUS[r.status][1]}`}>{STATUS[r.status][0]}</span></td><td>{r.unit}</td><td>{r.topic}</td><td className="muted small">{r.message}</td></tr>
                ))}</tbody>
              </table>
            </div>
            {s.error > 0 && <p className="muted small" style={{ margin: 0 }}>Rows with errors are not applied; the others go through when you confirm. You can also fix the file and upload it again.</p>}
            <div className="row gap end">
              <button type="button" className="btn btn-sm" onClick={() => { setPlan(null); setRows(null); }}>Cancel</button>
              <button type="button" className="btn btn-primary btn-sm" disabled={busy || !work} onClick={apply}><Icon name="check" /> Confirm: apply {work} row{work === 1 ? '' : 's'}</button>
            </div>
          </div>
        )}
      </div>
    </details>
  );
}
