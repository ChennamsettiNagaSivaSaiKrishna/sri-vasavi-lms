import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/client.js';

// GET helper: { data, error, loading, reload, setData }. Ignores responses that arrive after unmount or a path change.
export function useApi(path, { enabled = true } = {}) {
  const [state, setState] = useState({ data: null, error: null, loading: enabled });
  const seq = useRef(0);

  const load = useCallback(async (silent = false) => {
    if (!path) return null;
    const id = ++seq.current;
    if (!silent) setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await api.get(path);
      if (id === seq.current) setState({ data, error: null, loading: false });
      return data;
    } catch (error) {
      if (id === seq.current) setState((s) => ({ ...s, error, loading: false }));
      return null;
    }
  }, [path]);

  useEffect(() => { if (enabled) load(); return () => { seq.current++; }; }, [enabled, load]);

  return { ...state, reload: load, setData: (updater) => setState((s) => ({ ...s, data: typeof updater === 'function' ? updater(s.data) : updater })) };
}
