import { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import Pick from './Pick.jsx';
import { api } from '../api/client.js';
import { useUI } from '../context/UIContext.jsx';
import MatchChips, { personFields } from './MatchChips.jsx';
import { downloadText } from '../utils/certificate.js';
import { loadXLSX } from '../utils/xlsx.js';

// HOD (own departments), Principal and Admin: give faculty their students — from a spreadsheet, or by typing IDs — and review who has whom.
// A faculty member then sees those students' progress under My Students.
export default function AssignStudents() {
  const { toast, modal } = useUI();
  const file = useRef(null);
  const [faculty, setFaculty] = useState(null);
  const [open, setOpen] = useState(null);        // faculty whose students are listed
  const [students, setStudents] = useState([]);
  const [res, setRes] = useState(null);          // result of the last upload
  const [busy, setBusy] = useState(false);
  const [manual, setManual] = useState({ facultyId: '' });
  const [term, setTerm] = useState('');
  const [hits, setHits] = useState([]);
  const [cursor, setCursor] = useState(0);
  const [chosen, setChosen] = useState([]);

  const loadFaculty = () => api.get('/mentoring/faculty').then((d) => setFaculty(d.faculty)).catch((e) => toast(e.message, 'warn'));
  const loadStudents = (f) => api.get(`/mentoring/faculty/${f.id}/students`).then((d) => setStudents(d.students)).catch((e) => toast(e.message, 'warn'));
  useEffect(() => { loadFaculty(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const refresh = async () => { await loadFaculty(); if (open) await loadStudents(open); };

  const send = async (rows) => {
    setBusy(true); setRes(null);
    try {
      const out = await api.post('/mentoring/assign', { rows });
      setRes(out);
      toast(`${out.created} assigned${out.existing ? `, ${out.existing} already assigned` : ''}${out.errors.length ? `, ${out.errors.length} skipped` : ''}`, out.errors.length ? 'warn' : 'success');
      await refresh();
    } catch (e) { toast(e.message, 'warn'); } finally { setBusy(false); }
  };

  const parse = async (f) => {
    try {
      const XLSX = await loadXLSX();
      const wb = XLSX.read(await f.arrayBuffer());
      const sheet = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
      const pick = (r, ...names) => { const k = Object.keys(r).find((x) => names.includes(x.trim().toLowerCase())); return k ? String(r[k]).trim() : ''; };
      const rows = sheet.map((r) => ({ facultyId: pick(r, 'faculty id', 'facultyid', 'faculty', 'employee id', 'staff id'), studentId: pick(r, 'student id', 'studentid', 'student', 'roll', 'roll number', 'reg id', 'regid') }));
      if (!rows.length) throw new Error('The sheet has no rows');
      await send(rows);
    } catch (e) { toast(e.message || 'Could not read that file', 'warn'); }
  };

  // type-ahead: each keystroke (after a short pause) asks the server for matching students of this HOD's departments
  useEffect(() => {
    const t = term.trim();
    if (!t || !manual.facultyId) { setHits([]); return undefined; }
    let live = true;
    const timer = setTimeout(() => { api.get(`/mentoring/search?q=${encodeURIComponent(t)}&facultyId=${manual.facultyId}`).then((d) => { if (live) { setHits(d.students); setCursor(0); } }).catch(() => {}); }, 180);
    return () => { live = false; clearTimeout(timer); };
  }, [term, manual.facultyId]);
  const add = (h) => {
    if (h.assigned || chosen.some((c) => c.id === h.id)) return;
    setChosen((l) => [...l, h]); setTerm(''); setHits([]);
  };
  const onKey = (e) => {
    if (!hits.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setCursor((c) => Math.min(hits.length - 1, c + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setCursor((c) => Math.max(0, c - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); add(hits[cursor]); }
    else if (e.key === 'Escape') setHits([]);
  };
  const assignTyped = async (e) => {
    e.preventDefault();
    const f = faculty.find((x) => String(x.id) === manual.facultyId);
    if (!f || !chosen.length) return;
    await send(chosen.map((c) => ({ facultyId: f.regId, studentId: c.regId })));
    setChosen([]);
  };

  const view = (f) => { setOpen(f); setStudents([]); loadStudents(f); };
  const askRemove = (s) => modal({
    title: `Remove ${s.name}?`, body: <p><b>{s.name}</b> ({s.regId}) will no longer be one of {open.name}&apos;s students. Their courses and progress are not touched.</p>,
    actions: [{ label: 'Cancel', onClick: (c) => c() }, { label: 'Remove', cls: 'btn-primary', onClick: async (c) => { c(); try { await api.del(`/mentoring/faculty/${open.id}/students/${s.id}`); toast('Student removed', 'success'); await refresh(); } catch (e) { toast(e.message, 'warn'); } } }],
  });

  return (
    <div className="pane-in">
      <section className="clay pad" style={{ display: 'grid', gap: 12 }}>
        <div className="sec-title"><h3><Icon name="upload" /> Assign students to faculty</h3></div>
        <p className="muted small" style={{ margin: 0 }}>Upload a CSV or Excel sheet with two columns, <span className="mono">Faculty ID</span> and <span className="mono">Student ID</span>, one pair per row. Faculty and students must belong to your departments. Each faculty member then sees these students&apos; progress under <b>My Students</b>. Pairs that already exist are left alone.</p>
        <div className="row gap" style={{ flexWrap: 'wrap' }}>
          <button className="btn btn-sm" onClick={() => downloadText('faculty_students_template.csv', 'Faculty ID,Student ID\nFAC1001,VA22CSE1047\nFAC1001,VA22CSE1011\nFAC1002,VA22CSE1033\n', 'text/csv')}><Icon name="download" /> Template</button>
          <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => file.current.click()}><Icon name="upload" /> {busy ? 'Working…' : 'Choose file'}</button>
          <input ref={file} type="file" hidden accept=".csv,.xlsx,.xls" onChange={(e) => { if (e.target.files[0]) parse(e.target.files[0]); e.target.value = ''; }} />
        </div>
        {res && (
          <div className="unfold">
            <p style={{ margin: '4px 0' }}><b>{res.created}</b> assigned · <b>{res.existing}</b> already assigned · <b>{res.errors.length}</b> skipped</p>
            {res.errors.length > 0 && <>
              <ul className="small" style={{ margin: '6px 0 0', paddingLeft: 18 }}>{res.errors.slice(0, 50).map((e) => <li key={e.row} className="err">Row {e.row}: {e.message}</li>)}</ul>
              {res.errors.length > 50 && <p className="muted small">Showing the first 50 problems.</p>}
            </>}
          </div>
        )}
        <details open>
          <summary className="small"><b>Or pick students for one faculty member by name, roll number or mobile</b></summary>
          <form className="form-grid" onSubmit={assignTyped} style={{ marginTop: 10 }}>
            <Pick label="Faculty" value={manual.facultyId} onChange={(v) => { setManual({ ...manual, facultyId: v }); setChosen([]); }} required><option value="">Choose a faculty member…</option>{(faculty || []).map((f) => <option key={f.id} value={f.id}>{f.name} ({f.regId})</option>)}</Pick>
            <div className="field" style={{ position: 'relative' }}>
              <span>Students — start typing a name (s, se, sen…), a roll number or a mobile number</span>
              <div className="input-wrap"><Icon name="user" /><input value={term} onChange={(e) => setTerm(e.target.value)} onKeyDown={onKey} placeholder="e.g. se  ·  22A81A05  ·  98765" autoComplete="off" role="combobox" aria-expanded={hits.length > 0} aria-controls="stuHits" disabled={!manual.facultyId} /></div>
              {!manual.facultyId && <small className="hint">Choose the faculty member first.</small>}
              {hits.length > 0 && (
                <ul id="stuHits" role="listbox" className="typeahead unfold">
                  {hits.map((h, i) => (
                    <li key={h.id} role="option" aria-selected={i === cursor} className={`${i === cursor ? 'on' : ''} ${h.assigned || chosen.some((c) => c.id === h.id) ? 'dim' : ''}`}
                      onMouseDown={(e) => { e.preventDefault(); add(h); }} onMouseEnter={() => setCursor(i)}>
                      <b>{h.name}</b><span className="mono">{h.regId}</span><span className="muted small">{h.depts.join(', ')}{h.year ? ` · Year ${h.year}` : ''}{h.phone ? ` · ${h.phone}` : ''}</span>
                      {h.assigned && <span className="chip chip-green">Already assigned</span>}
                      <MatchChips q={term} fields={personFields(h)} />
                    </li>
                  ))}
                </ul>
              )}
              {term.trim() && !hits.length && manual.facultyId && <small className="hint">No student of your departments matches “{term.trim()}”.</small>}
            </div>
            {chosen.length > 0 && <div className="chips" style={{ gridColumn: '1 / -1' }}>{chosen.map((c) => <span key={c.id} className="chip chip-pick">{c.name} <span className="mono small">{c.regId}</span> <button type="button" className="chip-x" aria-label={`Remove ${c.name}`} onClick={() => setChosen((l) => l.filter((x) => x.id !== c.id))}>×</button></span>)}</div>}
            <div className="row gap end" style={{ gridColumn: '1 / -1' }}><button className="btn btn-primary btn-sm" disabled={busy || !manual.facultyId || !chosen.length}>Assign {chosen.length || ''} student{chosen.length === 1 ? '' : 's'}</button></div>
          </form>
        </details>
      </section>

      <section className="clay pad" style={{ display: 'grid', gap: 12 }}>
        <div className="sec-title"><h3><Icon name="users" /> Faculty and their students</h3></div>
        <div className="tbl-wrap">
          <table className="tbl cards">
            <thead><tr><th>ID</th><th>Faculty</th><th>Depts</th><th>Students</th><th /></tr></thead>
            <tbody>
              {(faculty || []).map((f) => (
                <tr key={f.id} className={open?.id === f.id ? 'sel' : ''}>
                  <td data-l="ID" className="mono">{f.regId}</td><td data-l="Faculty"><b>{f.name}</b></td><td data-l="Depts">{f.depts.join(', ')}</td><td data-l="Students">{f.students}</td>
                  <td><button className="btn btn-sm" onClick={() => (open?.id === f.id ? setOpen(null) : view(f))}>{open?.id === f.id ? 'Hide' : 'View students'}</button></td>
                </tr>
              ))}
              {faculty && !faculty.length && <tr><td colSpan={5} className="muted">There is no faculty member in your departments yet.</td></tr>}
            </tbody>
          </table>
        </div>
        {open && (
          <div className="unfold" style={{ display: 'grid', gap: 8 }}>
            <h4 style={{ margin: '6px 0 0' }}>{open.name}&apos;s students ({students.length})</h4>
            <div className="tbl-wrap">
              <table className="tbl cards">
                <thead><tr><th>Roll</th><th>Name</th><th>Depts</th><th>Year</th><th /></tr></thead>
                <tbody>
                  {students.map((s) => (
                    <tr key={s.id}><td data-l="Roll" className="mono">{s.regId}</td><td data-l="Name">{s.name}</td><td data-l="Depts">{s.depts.join(', ')}</td><td data-l="Year">{s.year ?? '–'}</td>
                      <td><button className="btn btn-sm" onClick={() => askRemove(s)}><Icon name="trash" /> Remove</button></td></tr>
                  ))}
                  {!students.length && <tr><td colSpan={5} className="muted">No students assigned yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
