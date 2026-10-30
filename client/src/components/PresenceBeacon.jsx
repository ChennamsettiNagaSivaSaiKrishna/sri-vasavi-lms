import { useEffect } from 'react';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useUI } from '../context/UIContext.jsx';

const EVERY_MS = 120_000;

// Automatic attendance: while a student has the app open and visible, a heartbeat counts their online time on the server.
// Once the admin-set minutes are reached the student is marked present for the day and the heartbeat stops until tomorrow.
export default function PresenceBeacon() {
  const { user, refresh } = useAuth();
  const { toast } = useUI();

  useEffect(() => {
    if (user.activeRole !== 'student') return undefined;
    const key = `sv.present.${user.id}`;
    const today = () => new Date().toISOString().slice(0, 10);
    let stopped = false;
    try { if (sessionStorage.getItem(key) === today()) return undefined; } catch { /* storage unavailable */ }

    const ping = async () => {
      if (stopped || document.hidden) return;
      try {
        const r = await api.post('/presence/ping', {});
        if (r.present) {
          stopped = true; clearInterval(timer);
          try { sessionStorage.setItem(key, today()); } catch { /* storage unavailable */ }
          toast('Attendance marked — you are present today', 'success');
          refresh().catch(() => {});
        }
      } catch { /* offline: try again on the next beat */ }
    };
    const timer = setInterval(ping, EVERY_MS);
    ping();
    const onVis = () => { if (!document.hidden) ping(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { stopped = true; clearInterval(timer); document.removeEventListener('visibilitychange', onVis); };
  }, [user.id, user.activeRole]); // eslint-disable-line react-hooks/exhaustive-deps

  return null;
}
