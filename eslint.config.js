module.exports = [
  {
    ignores: ['node_modules/**', 'public/vendor/**', 'data/**', 'edge-kiosk-profile/**', 'server/winact.exe']
  },
  {
    files: ['server/**/*.js', 'scripts/**/*.js', 'api-server.js', 'settings.js', 'public/js/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'commonjs'
    },
    rules: {
      'no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
      'no-empty': ['error', { allowEmptyCatch: false }],
      'no-prototype-builtins': 'error',
      'no-path-concat': 'error',
      eqeqeq: ['warn', 'smart'],
      'no-var': 'error',
      'prefer-const': 'warn'
    }
  }
];
