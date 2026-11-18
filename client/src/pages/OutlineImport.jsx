import { useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import OutlineEditor from '../components/OutlineEditor.jsx';
import { api } from '../api/client.js';
import { useUI } from '../context/UIContext.jsx';
import { loadXLSX } from '../utils/xlsx.js';
import { exportTable } from '../utils/exporter.js';
import { fromCourse, fromRows, toRows, toLayoutUnits } from '../utils/outlineEditor.js';

const COLS = ['Action', 'ID', 'Unit', 'Topic', 'Video URL', 'Duration (seconds)', 'Notes'];

// Bulk course outline. Download a template (or the course as it is now), fill it in, upload it, then FIX it in the editor (rename, reorder, move topics between
// units, add, remove, correct a link) and confirm. "Edit order & units" opens the same editor on the course as it is, to reorder and move what is already there.
export default function OutlineImport({ courseId, courseTitle, units, onDone }) {
  const { toast } = useUI();
  const file = useRef(null);
  const [editor, setEditor] = useState(null);   // { mode: 'upload' | 'layout', model, id }
  const [busy, setBusy] = useState(false);
  const path = `/author/courses/${courseId}/import`;

  const template = (format) => exportTable({ title: 'course-outline-template', columns: COLS, rows: [
    ['add', '', 'Unit 1: Basics', 'Introduction', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 750, 'Optional notes shown under the video'],
    ['add', '', 'Unit 1: Basics', 'Variables', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 600, ''],
  ] }, format);
  const current = (format) => exportTable({ title: `${courseTitle} outline`, columns: COLS, rows: units.flatMap((u) => u.topics.map((t) => {
    const v = t.items.find((i) => i.kind === 'video'), n = t.items.find((i) => i.kind === 'note');
    return ['update', t.id, u.title, t.title, v ? v.src : '', v ? v.duration : '', n ? n.body : ''];
  })) }, format);

  const read = async (f) => {
    setBusy(true);
    try {
      const XLSX = await loadXLSX();
      const wb = XLSX.read(await f.arrayBuffer());
      const sheet = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: false });
      const pick = (r, ...names) => { const k = Object.keys(r).find((x) => names.includes(x.trim().toLowerCase())); return k ? String(r[k]).trim() : ''; };
      const list = sheet.map((r) => ({ action: pick(r, 'action'), id: pick(r, 'id', 'topic id'), unit: pick(r, 'unit'), topic: pick(r, 'topic'), video: pick(r, 'video url', 'video', 'url', 'link'),
        duration: pick(r, 'duration (seconds)', 'duration', 'seconds'), notes: pick(r, 'notes', 'note') }));
      if (!list.length) throw new Error('The sheet has no rows');
      const plan = await api.post(path, { rows: list, apply: false });   // what the server makes of the file as it is, shown next to each row
      setEditor({ mode: 'upload', model: fromRows(list, plan), id: Date.now() });
    } catch (e) { toast(e.message || 'Could not read that file', 'warn'); } finally { setBusy(false); if (file.current) file.current.value = ''; }
  };

  const body = (model, mode, apply) => {
    const { rows } = toRows(model);
    return mode === 'layout' ? { rows, units: toLayoutUnits(model), layout: true, apply } : { rows, apply };
  };
  const check = (model) => api.post(path, body(model, editor.mode, false));
  const apply = async (model) => {
    const out = await api.post(path, body(model, editor.mode, true));
    if (out.blocked || !out.applied) throw new Error(`Nothing was saved: ${(out.rows.find((r) => r.status === 'error') || {}).message || 'the server refused the changes'}`);
    const s = out.summary;
    toast(editor.mode === 'layout' ? 'Course layout saved. Students keep their progress.' : `${s.create} added, ${s.update} updated, ${s.skip} skipped${s.error ? `, ${s.error} left out because of problems` : ''}`, s.error ? 'warn' : 'success');
    setEditor(null); onDone();
  };

  if (editor) {
    return (
      <OutlineEditor key={editor.id} initial={editor.model} mode={editor.mode} onCheck={check} onApply={apply} onClose={() => setEditor(null)}
        title={editor.mode === 'layout' ? `${courseTitle}: order & units` : 'Review your upload'}
        intro={editor.mode === 'layout'
          ? 'Drag the grip (or use the arrows) to reorder, use "Move to unit…" to change a topic\'s unit, rename units and topics, add new ones. Nothing is saved until you press Save changes, and every student keeps their progress.'
          : 'This is how the file will land in the course. Fix names and links, reorder, move topics between units, add or remove rows, then confirm. Nothing is saved until you confirm.'} />
    );
  }

  return (
    <details className="clay pad">
      <summary><Icon name="upload" /> <b>Bulk upload</b> — build or change this course from CSV / Excel, or reorder it here</summary>
      <div style={{ display: 'grid', gap: 12, marginTop: 12 }}>
        <p className="muted small" style={{ margin: 0 }}>
          One row per topic. <b>Action</b>: <code>add</code> (default) creates new topics and skips ones that already exist; <code>update</code> changes an existing topic and keeps anything you leave blank;
          <code> replace</code> overwrites it (blank notes remove the notes). Topics are matched by Unit + Topic name, or by <b>ID</b>. Duration in seconds (750 = 12:30). Nothing is ever deleted, and students&apos; progress is kept.
          After you choose the file you can edit, reorder and move the topics before confirming.
          New topics in a published course appear to students straight away; a draft course stays hidden until you publish it.
        </p>
        <div className="row gap" style={{ flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-sm" onClick={() => template('csv')}><Icon name="download" /> Template (CSV)</button>
          <button type="button" className="btn btn-sm" onClick={() => template('xlsx')}><Icon name="download" /> Template (Excel)</button>
          <button type="button" className="btn btn-sm" disabled={!units.length} onClick={() => current('csv')}><Icon name="download" /> This course now (CSV)</button>
          <button type="button" className="btn btn-sm" disabled={!units.length} onClick={() => current('xlsx')}><Icon name="download" /> This course now (Excel)</button>
          <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => file.current && file.current.click()}><Icon name="upload" /> {busy ? 'Working…' : 'Choose file'}</button>
          <button type="button" className="btn btn-sm" disabled={!units.length || busy} onClick={() => setEditor({ mode: 'layout', model: fromCourse(units), id: Date.now() })}><Icon name="layers" /> Edit order &amp; units</button>
          <input ref={file} type="file" hidden accept=".csv,.xlsx,.xls" onChange={(e) => e.target.files[0] && read(e.target.files[0])} />
        </div>
      </div>
    </details>
  );
}
