/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        emerald: { 950: '#062a20', 900: '#0a3a2c', 800: '#0f4d3a', 700: '#145f48', 600: '#1b7559', 100: '#dcebe4', 50: '#eef6f2' },
        cream: { 50: '#fffdf8', 100: '#fbf7ee', 200: '#f4ecd9', 300: '#e9dcbc' },
        gold: { 300: '#ecd496', 400: '#e2c275', 500: '#c9a24a', 600: '#a8832f', 700: '#86671f' },
        ink: '#1f2a24',
        chilli: '#b4432a',
      },
      fontFamily: {
        display: ['"Cormorant Garamond"', 'Georgia', 'serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
      boxShadow: { card: '0 10px 30px -12px rgba(10,58,44,0.25)' },
      keyframes: { fadeUp: { '0%': { opacity: 0, transform: 'translateY(12px)' }, '100%': { opacity: 1, transform: 'none' } } },
      animation: { 'fade-up': 'fadeUp .6s ease both' },
    },
  },
  plugins: [],
}
