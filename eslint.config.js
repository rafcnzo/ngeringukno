// Light lint: only catches undefined names (real bugs) and unused variables (dead code). No style rules.
const globals = require('globals');

const rules = {
  'no-undef': 'error',
  'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^_' }],
};

module.exports = [
  { ignores: ['node_modules/**', 'vendor/**', 'dist/**', 'plugin/**', '.claude/**', 'assets/**', 'bin/**'] },
  {
    files: ['src/main/**/*.js', 'src/shared/**/*.js', 'src/server/**/*.js', 'scripts/**/*.js', 'test/**/*.js', '*.js'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'commonjs', globals: { ...globals.node } },
    rules,
  },
  {
    files: ['src/renderer/**/*.js'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'script',
      globals: {
        ...globals.browser,
        // classic <script> files share one global scope (see the script tags at the end of index.html)
        Hls: 'readonly', // assets/hls.min.js
        TRACK_SORT_MODES: 'readonly', sortTracks: 'readonly', backfillAddedAt: 'readonly', enableTrackSort: 'readonly', // track-sort.js
        RTL_CHAR_RE: 'readonly', isRtlText: 'readonly', // lyrics-rtl.js
        // typeof-guarded so the same files also load under node --test
        module: 'readonly',
        require: 'readonly',
      },
    },
    rules,
  },
];
