const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        bg: token('bg'),
        surface: token('surface'),
        ink: token('ink'),
        muted: token('muted'),
        accent: token('accent'),
        accent2: token('accent2'),
        line: token('line'),
      },
      fontFamily: {
        display: ['var(--font-display)'],
        sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 2px rgb(var(--ink) / 0.06), 0 8px 24px -12px rgb(var(--ink) / 0.18)',
      },
    },
  },
  plugins: [],
};
