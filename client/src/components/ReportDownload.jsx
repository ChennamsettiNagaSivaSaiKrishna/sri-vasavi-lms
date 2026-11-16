import { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { useUI } from '../context/UIContext.jsx';

const FMT = { pdf: ['PDF', 'Best for reading and printing', 'file'], xlsx: ['Excel', 'Opens in a spreadsheet', 'layers'], docx: ['Word', 'Edit or print in Word', 'notes'] };

// Split download button: the main part downloads the first format in one tap, the arrow offers the others.
//   kind 'report'  -> the student's own report (getData returns GET /tests/:id/report)
//   kind 'results' -> the faculty's results sheet (getData returns GET /author/tests/:id/results)
// The files are built in the browser; the PDF library loads only when a PDF is asked for.
export default function ReportDownload({ kind, label, getData, formats = ['pdf', 'xlsx', 'docx'], small = false, align = 'left' }) {
  const { toast } = useUI();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const box = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') { setOpen(false); } };
    document.addEventListener('pointerdown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  const run = async (format) => {
    setOpen(false); setBusy(true);
    try {
      const data = await getData();
      const q = await import('../utils/quizFiles.js');
      q.saveFile(kind === 'results' ? await q.buildResults(data, format) : await q.buildStudentReport(data, format));
      toast(`${FMT[format][0]} file downloaded`, 'success');
    } catch (e) { toast(e.message || 'Could not create the file', 'warn'); } finally { setBusy(false); }
  };

  return (
    <div className="rb" ref={box}>
      <div className={`rb-split ${small ? 'sm' : ''}`}>
        <button type="button" disabled={busy} onClick={() => run(formats[0])}><Icon name="download" /> {busy ? 'Preparing…' : `${label} (${FMT[formats[0]][0]})`}</button>
        <button type="button" disabled={busy} aria-haspopup="menu" aria-expanded={open} aria-label="Other formats" onClick={() => setOpen((o) => !o)}><Icon name="chevD" /></button>
      </div>
      {open && (
        <div className={`rb-menu ${align === 'right' ? 'right' : ''}`} role="menu">
          {formats.map((f) => <button key={f} type="button" role="menuitem" onClick={() => run(f)}><Icon name={FMT[f][2]} /><span>{FMT[f][0]}<small>{FMT[f][1]}</small></span></button>)}
        </div>
      )}
    </div>
  );
}
