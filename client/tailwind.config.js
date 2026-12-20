/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './src/**/*.{js,jsx}',
    './client/index.html',
    './client/src/**/*.{js,jsx}',
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        background: '#0B0D12',
        surface: '#141720',
        'surface-elevated': '#1C202B',
        accent: {
          DEFAULT: '#7C3AED',
          hover: '#6D28D9',
          light: '#A78BFA',
          muted: 'rgba(124, 58, 237, 0.15)',
        },
        text: {
          primary: '#F4F5F7',
          muted: '#9CA3AF',
        },
        border: {
          subtle: '#272B38',
          DEFAULT: '#1E2330',
        },
      },
    },
  },
  plugins: [],
};
