import { createContext, useContext, useEffect, useMemo, useState } from 'react';

const ThemeCtx = createContext(null);
export const useTheme = () => useContext(ThemeCtx);

export const ACCENTS = [
  { id: 'violet', color: '#6c5ce7', label: 'Violet' },
  { id: 'saffron', color: '#e8832a', label: 'Saffron' },
  { id: 'teal', color: '#14a39a', label: 'Teal' },
  { id: 'rose', color: '#e0457b', label: 'Rose' },
];

const read = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } };

export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(() => read('sv.theme', matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  const [accent, setAccent] = useState(() => read('sv.accent', 'violet'));

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.accent = accent;
    write('sv.theme', theme); write('sv.accent', accent);
  }, [theme, accent]);

  const value = useMemo(() => ({ theme, accent, setAccent, toggleTheme: () => setTheme((t) => (t === 'dark' ? 'light' : 'dark')) }), [theme, accent]);
  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
}
