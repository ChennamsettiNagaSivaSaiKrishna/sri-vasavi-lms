import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, tokenStore, setUnauthorizedHandler } from '../api/client.js';

const AuthCtx = createContext(null);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(!!tokenStore.get());

  const logout = useCallback(() => { tokenStore.set(null); setUser(null); }, []);
  const refresh = useCallback(async () => { const { user: u } = await api.get('/auth/me'); setUser(u); return u; }, []);

  useEffect(() => {
    setUnauthorizedHandler(logout);
    if (!tokenStore.get()) return;
    refresh().catch(logout).finally(() => setBooting(false));
  }, [logout, refresh]);

  const login = useCallback(async (regId, password) => {
    // When a whole college signs in at once the server answers 503 "busy" instead of queueing for minutes: wait a moment and try again, so the student just sees the spinner.
    for (let attempt = 0; ; attempt++) {
      try {
        const { token, user: u } = await api.post('/auth/login', { regId, password });
        tokenStore.set(token); setUser(u); return u;
      } catch (e) {
        // "busy" (503) is retried for about 4 minutes; a refused or dropped connection (status 0) is retried for about 40 seconds, then the student is told
        // (a sign-in that was never received is safe to send again, and a student who is really offline should not wait minutes to hear it)
        if ((e.status !== 503 && e.status !== 0) || attempt >= (e.status === 0 ? 8 : 20)) throw e;
        // back off (2.5 s growing to 20 s, with jitter) so a crowd does not keep knocking at the same moment; about 4 minutes in all
        await new Promise((r) => setTimeout(r, Math.min(20000, 2500 * 1.25 ** attempt) * (0.7 + Math.random() * 0.6)));
      }
    }
  }, []);

  // The Admin's hidden tools (UI Builder, Certificate Template): a right access code returns a new token that opens them for this sign-in. A wrong code answers false and nothing else.
  const unlockTools = useCallback(async (phrase) => {
    const r = await api.post('/auth/unlock-tools', { phrase });
    if (!r.unlocked) return false;
    tokenStore.set(r.token); setUser(r.user); return true;
  }, []);
  const lockTools = useCallback(async () => {
    const r = await api.del('/auth/unlock-tools');
    tokenStore.set(r.token); setUser(r.user);
  }, []);

  const switchRole = useCallback(async (role) => {
    const { token, user: u } = await api.post('/auth/switch-role', { role });
    tokenStore.set(token); setUser(u); return u;
  }, []);

  // Other sessions of the account end on the server; this one continues on the fresh token.
  const changePassword = useCallback(async (currentPassword, newPassword) => {
    const { token, user: u } = await api.post('/auth/change-password', { currentPassword, newPassword });
    tokenStore.set(token); setUser(u);
  }, []);

  const value = useMemo(() => ({ user, booting, login, logout, refresh, switchRole, unlockTools, lockTools, changePassword, patchUser: (p) => setUser((u) => (u ? { ...u, ...p } : u)) }), [user, booting, login, logout, refresh, switchRole, unlockTools, lockTools, changePassword]);
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}
