import { useEffect, useState } from 'react';
import Icon from './Icon.jsx';
import { Mini } from './AchBadge.jsx';
import { useApi } from '../hooks/useApi.js';
import { useUI } from '../context/UIContext.jsx';
import { api } from '../api/client.js';

const MAX = 5;
const label = (b) => (b.tierName ? `${b.tierName} ${b.stepName}` : 'Earned');

// Personal information: the student picks up to 5 of the badges they have earned to show next to their name on the department leaderboard
export default function BadgePicker() {
  const { toast } = useUI();
  const ach = useApi('/achievements');
  const [sel, setSel] = useState(null);   // the keys chosen, in order (null until the badges have loaded)
  const [busy, setBusy] = useState(false);

  const earned = (ach.data?.badges || []).filter((b) => b.earned);
  const saved = earned.filter((b) => b.pos).sort((a, b) => a.pos - b.pos).map((b) => b.key);
  useEffect(() => { if (ach.data && sel === null) setSel(saved); }, [ach.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const chosen = sel || [];
  const byKey = Object.fromEntries(earned.map((b) => [b.key, b]));
  const dirty = sel !== null && JSON.stringify(sel) !== JSON.stringify(saved);

  const toggle = (k) => {
    if (chosen.includes(k)) setSel(chosen.filter((x) => x !== k));
    else if (chosen.length < MAX) setSel([...chosen, k]);
    else toast(`You can keep up to ${MAX} badges. Remove one first.`, 'warn');
  };
  const move = (i, d) => { const n = [...chosen]; [n[i], n[i + d]] = [n[i + d], n[i]]; setSel(n); };
  const save = async () => {
    setBusy(true);
    try { await api.put('/achievements/showcase', { keys: chosen }); await ach.reload(true); toast(chosen.length ? `Saved: ${chosen.length} badge${chosen.length > 1 ? 's' : ''} now show next to your name` : 'Saved: no badges are shown next to your name', 'success'); } catch (e) { toast(e.message, 'warn'); } finally { setBusy(false); }
  };

  return (
    <section className="clay pad">
      <div className="sec-title"><h3><Icon name="award" /> Badges on my profile</h3><span className={`chip ${dirty ? 'chip-amber' : 'chip-green'}`}>{dirty ? 'Unsaved changes' : `${chosen.length} of ${MAX} shown`}</span></div>
      <p className="muted small" style={{ margin: '4px 0 0' }}>Pick up to <b>{MAX}</b> of the badges you have earned. Everyone in your department sees them next to your name on the leaderboard (not while Anonymous mode is on).</p>
      {!ach.data ? <p className="muted small">Loading…</p> : !earned.length ? <p className="muted small" style={{ marginTop: 12 }}>You have not earned any badges yet. They appear here as you earn them.</p> : (
        <>
          <div className="bp-slots" aria-label="Chosen badges">
            {Array.from({ length: MAX }, (_, i) => {
              const b = byKey[chosen[i]];
              return b ? (
                <div key={b.key} className="bp-slot full">
                  <Mini b={b} />
                  <button type="button" className="x" onClick={() => toggle(b.key)} aria-label={`Remove ${b.name}`}><Icon name="x" /></button>
                  <span className="mv">
                    {i > 0 && <button type="button" onClick={() => move(i, -1)} aria-label={`Move ${b.name} left`} title="Move left"><Icon name="chevL" /></button>}
                    {i < chosen.length - 1 && <button type="button" onClick={() => move(i, 1)} aria-label={`Move ${b.name} right`} title="Move right"><Icon name="chevR" /></button>}
                  </span>
                </div>
              ) : <div key={`e${i}`} className="bp-slot">{i + 1}</div>;
            })}
          </div>
          <div className="bp-note">{chosen.length >= MAX ? `You have ${MAX}. Remove one to pick another.` : 'Tap a badge to add it. Use the arrows under a badge to change the order.'}</div>
          <div className="bp-pick">
            {earned.map((b) => {
              const on = chosen.includes(b.key), off = !on && chosen.length >= MAX;
              return (
                <button type="button" key={b.key} className={`bp-pk ${on ? 'sel' : ''} ${off ? 'off' : ''}`} onClick={() => toggle(b.key)} aria-pressed={on} aria-disabled={off || undefined}>
                  <Mini b={b} /><span style={{ minWidth: 0 }}><b>{b.name}</b><small>{label(b)}</small></span><span className="ck">{on ? chosen.indexOf(b.key) + 1 : ''}</span>
                </button>
              );
            })}
          </div>
          <div className="row gap end" style={{ marginTop: 12 }}>
            <button type="button" className="btn btn-sm" disabled={busy || !chosen.length} onClick={() => setSel([])}>Clear all</button>
            <button type="button" className="btn btn-primary" disabled={busy || !dirty} onClick={save}><Icon name="save" /> {busy ? 'Saving…' : 'Save'}</button>
          </div>
        </>
      )}
    </section>
  );
}
