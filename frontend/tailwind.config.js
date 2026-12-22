/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#FDF2F2',
          100: '#FCE4E4',
          200: '#F5C2C2',
          300: '#E89292',
          400: '#C95858',
          500: '#A62C2C',
          600: '#8E1C1C',
          700: '#7F1111',
          800: '#6B0F0F',
          900: '#5A0D0D',
        },
        surface: {
          bg: '#FAF8F8',
          card: '#FFFFFF',
          border: '#E9E2E2',
          muted: '#6B5F5F',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 2px 0 rgba(15, 23, 42, 0.05), 0 1px 3px 0 rgba(15, 23, 42, 0.03)',
        elevated: '0 10px 30px -8px rgba(15, 23, 42, 0.12), 0 2px 8px -2px rgba(15, 23, 42, 0.06)',
      },
    },
  },
  plugins: [],
};
