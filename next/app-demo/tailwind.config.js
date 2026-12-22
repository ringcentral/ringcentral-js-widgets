const baseConfig = require('../../tailwind.base.config');

const base = baseConfig({
  common: true,
  smartNotes: true,
});

/** @type {import('tailwindcss').Config} */
module.exports = {
  presets: [base],
  content: [
    ...base.content,
    './src/index.html',
    './src/**/*.{tsx,ts}',
    './pages/**/*.{html,tsx,ts}',
  ],
};
