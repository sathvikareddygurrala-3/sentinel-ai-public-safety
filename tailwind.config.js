/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter Variable"', 'Inter', 'Segoe UI', 'system-ui', 'sans-serif'],
      },
      colors: {
        navy: {
          950: '#040a15',
          900: '#071426',
          850: '#0a1a30',
          800: '#0f2440',
          700: '#17365d',
          600: '#234c7d',
        },
        brand: {
          red: '#ef4444',
          orange: '#f97316',
          amber: '#f59e0b',
          green: '#10b981',
          cyan: '#22d3ee',
          blue: '#3b82f6',
          violet: '#8b5cf6',
        },
      },
      boxShadow: {
        card: '0 1px 2px rgba(2, 8, 23, 0.06), 0 10px 30px -12px rgba(2, 8, 23, 0.25)',
        glow: '0 0 0 1px rgba(239, 68, 68, 0.25), 0 12px 40px -10px rgba(239, 68, 68, 0.55)',
      },
      keyframes: {
        'pulse-ring': {
          '0%': { transform: 'scale(0.9)', opacity: '0.7' },
          '80%, 100%': { transform: 'scale(1.9)', opacity: '0' },
        },
        'slide-up': {
          '0%': { transform: 'translateY(12px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
        scan: {
          '0%': { transform: 'translateY(-100%)' },
          '100%': { transform: 'translateY(400%)' },
        },
      },
      animation: {
        'pulse-ring': 'pulse-ring 1.8s cubic-bezier(0.2, 0.6, 0.4, 1) infinite',
        'slide-up': 'slide-up 0.25s ease-out both',
        scan: 'scan 4s linear infinite',
      },
    },
  },
  plugins: [],
};
