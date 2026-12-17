import config from '@nodedrop/config/eslint.config.js';

export default [
  ...config,
  // Local runtime data and separately installed third-party packages.
  { ignores: ['temp/**', 'custom-nodes/**', 'official-nodes/**', 'git-repos/**'] },
];
