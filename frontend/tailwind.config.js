/** @type {import('tailwindcss').Config} */

// Atlas palette. The gray scale runs from the light "paper" tones to the dark
// "lamp-lit" surfaces of the design, so existing light/dark utility pairs
// (bg-white / dark:bg-gray-800, text-gray-600 / dark:text-gray-400, …) land
// on the design's tokens. Indigo, the old accent, is remapped to warm amber.
const gray = {
  50: '#f6f4ee',
  100: '#ece9df',
  200: '#e2ddd0',
  300: '#c4c0b4',
  400: '#84847f',
  500: '#6f6e64',
  600: '#3a3c45',
  700: '#25272e',
  800: '#15161b',
  900: '#0b0c0f',
  950: '#08090b',
};

const amber = {
  50: '#faf4ea',
  100: '#f3e5cf',
  200: '#ead2ae',
  300: '#e7c39c',
  400: '#d6a878',
  500: '#c18e58',
  600: '#a66f2b',
  700: '#8a5a1f',
  800: '#6b4517',
  900: '#3d2a12',
  950: '#1a1408',
};

export default {
  darkMode: 'class',
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        gray,
        indigo: amber,
        primary: amber,
        atlas: {
          bg: 'var(--bg)',
          'bg-elev': 'var(--bg-elev)',
          surface: 'var(--surface)',
          'surface-2': 'var(--surface-2)',
          'surface-3': 'var(--surface-3)',
          border: 'var(--border)',
          'border-strong': 'var(--border-strong)',
          ink: 'var(--ink)',
          'ink-2': 'var(--ink-2)',
          'ink-3': 'var(--ink-3)',
          muted: 'var(--muted)',
          accent: 'var(--accent)',
          'accent-2': 'var(--accent-2)',
          'accent-soft': 'var(--accent-soft)',
          'accent-line': 'var(--accent-line)',
          'accent-ink': 'var(--accent-ink)',
          success: 'var(--success)',
          'success-soft': 'var(--success-soft)',
          danger: 'var(--danger)',
          'danger-soft': 'var(--danger-soft)',
          info: 'var(--info)',
          'info-soft': 'var(--info-soft)',
        },
      },
      borderColor: {
        DEFAULT: 'var(--border)',
      },
      fontFamily: {
        sans: ['Geist', '-apple-system', '"Segoe UI"', 'sans-serif'],
        display: ['Newsreader', '"Times New Roman"', 'serif'],
        mono: ['"Geist Mono"', 'ui-monospace', '"SF Mono"', 'Menlo', 'monospace'],
      },
      borderRadius: {
        lg: '7px',
        xl: '10px',
        '2xl': '14px',
      },
    },
  },
  plugins: [],
}
