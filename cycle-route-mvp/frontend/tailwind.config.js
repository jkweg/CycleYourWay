/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ["'Source Sans 3'", 'ui-sans-serif', 'system-ui', 'sans-serif'] },
      colors: {
        'burnt-orange': { DEFAULT: '#b5cf6b', dark: '#a4541a', deeper: '#731414' },
        vanilla: { DEFAULT: '#fefae0', deep: '#f1eac4' },
        ink: { DEFAULT: '#283618', muted: '#4a5734' },
        wine: { DEFAULT: '#731414', light: '#8c1b1b' },
        poppy: '#ee5a36', sky2: '#7ecefd', ochre: '#dda15e', leaf: '#b5cf6b', rose2: '#f6b8b0',
        rust: '#9b4d16',
        sage: { DEFAULT: '#606c38', soft: '#e6edcd', light: '#b5cf6b' },
        cream: '#fffdf1',
        sand: '#d8cc9a',
        water: '#a8dcf5',
        stone: { 50: '#fbfaf0', 100: '#f3f1dc', 200: '#e3e1c3', 300: '#c9c9a3', 400: '#6f764c', 500: '#5f673f', 600: '#525b35', 700: '#414a28', 800: '#2f3a1c', 900: '#222c12' },
        orange: { 50: '#fbf0dc', 100: '#f5dfbb', 200: '#ebca98', 300: '#dda15e', 400: '#d08e46', 500: '#bc6c25', 600: '#a85e1d', 700: '#8f4f17', 800: '#7d4312', 900: '#64350d', 950: '#4a2608' },
      },
      backgroundImage: { 'gradient-conic': 'conic-gradient(var(--conic-position), var(--tw-gradient-stops))' },
    },
  },
  plugins: [],
}
