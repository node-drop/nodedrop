import config from '@nodedrop/config/eslint.react.config.js';

export default [
  ...config,
  // Built widget artifacts. Lint source files separately from generated bundles.
  { ignores: ['public/widgets/**/*.js'] },
];
