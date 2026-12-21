import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    path.join(__dirname, 'index.html'),
    path.join(__dirname, 'src/**/*.{js,jsx}'),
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
