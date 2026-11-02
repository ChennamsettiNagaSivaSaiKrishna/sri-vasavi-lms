import Icon from './Icon.jsx';
import { ACCENTS, useTheme } from '../context/ThemeContext.jsx';

// Accent colour dots + dark/light toggle. Used on the landing bar, login and the signed-in header.
// `compact`: on phones the four accent dots collapse into one 44px button that shows the current accent and cycles to the next on tap.
export default function ThemeSwitcher({ className = '', compact = false }) {
  const { theme, accent, setAccent, toggleTheme } = useTheme();
  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <div className={`flex items-center gap-1.5 rounded-full bg-surface px-2 py-1.5 shadow-clay-sm${compact ? ' sw-compact' : ''}`} role="radiogroup" aria-label="Accent colour">
        {ACCENTS.map((a, i) => (
          <button key={a.id} type="button" role="radio" aria-checked={accent === a.id} aria-label={compact && accent === a.id ? `${a.label} accent, tap for the next colour` : a.label} title={a.label}
            onClick={() => setAccent(compact && accent === a.id && matchMedia('(max-width: 760px)').matches ? ACCENTS[(i + 1) % ACCENTS.length].id : a.id)}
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
