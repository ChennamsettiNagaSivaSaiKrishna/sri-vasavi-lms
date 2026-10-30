import Icon from './Icon.jsx';
import { ACCENTS, useTheme } from '../context/ThemeContext.jsx';

// Accent colour dots + dark/light toggle. Used on the landing bar, login and the signed-in header.
export default function ThemeSwitcher({ className = '' }) {
  const { theme, accent, setAccent, toggleTheme } = useTheme();
  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <div className="flex items-center gap-1.5 rounded-full bg-surface px-2 py-1.5 shadow-clay-sm" role="radiogroup" aria-label="Accent colour">
        {ACCENTS.map((a) => (
          <button key={a.id} type="button" role="radio" aria-checked={accent === a.id} aria-label={a.label} title={a.label} onClick={() => setAccent(a.id)}
            className="relative h-5 w-5 rounded-full border-2 transition-transform hover:scale-110 after:absolute after:-inset-[7px] after:content-['']"
            style={{ background: a.color, borderColor: accent === a.id ? 'var(--ink)' : 'transparent' }} />
        ))}
      </div>
      <button type="button" onClick={toggleTheme} aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        className="grid h-11 w-11 place-items-center rounded-full bg-surface text-ink shadow-clay-sm active:shadow-press">
        <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
      </button>
    </div>
  );
}
