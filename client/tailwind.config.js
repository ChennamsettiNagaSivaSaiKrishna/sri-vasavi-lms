/** Tailwind is used for new screens only. Tokens map to the CSS variables in src/styles/styles.css (single source of truth). */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  corePlugins: { preflight: false }, // keep the original stylesheet undisturbed
  theme: {
    extend: {
      colors: {
        bg: 'var(--bg)', surface: 'var(--surface)', ink: 'var(--ink)', muted: 'var(--muted)', line: 'var(--line)',
        saffron: 'var(--saffron)', gold: 'var(--gold)', lotus: 'var(--lotus)', violet: 'var(--violet)', indigo: 'var(--indigo)',
      },
      fontFamily: { sans: 'var(--font)', display: 'var(--display)', mono: 'var(--mono)' },
      borderRadius: { clay: 'var(--r)', 'clay-sm': 'var(--r-sm)' },
      boxShadow: { clay: 'var(--clay-shadow)', 'clay-sm': 'var(--clay-shadow-sm)', press: 'var(--press)' },
      backdropBlur: { glass: '28px' },
    },
  },
};
