import js from '@eslint/js'
import globals from 'globals'
import react from 'eslint-plugin-react'
import reactHooks from 'eslint-plugin-react-hooks'

// Controllo statico del progetto (`npm run lint`): nomi inesistenti o inutilizzati, errori di sintassi, regole degli hook di React.
// Non è un formattatore: lo stile non si controlla.
// `no-control-regex` è spento: nelle regex di pulizia (nomi di file, testo) i caratteri di controllo sono voluti.
const unused = ['error', { args: 'none', varsIgnorePattern: '^_', caughtErrors: 'none', ignoreRestSiblings: true }]

export default [
  { ignores: ['dist/**', 'release/**', 'node_modules/**', 'docs/**', 'design/**', 'assets/**'] },

  // Processo principale di Electron e moduli CommonJS: Node.
  {
    files: ['electron/**/*.cjs', 'tests/**/*.cjs'],
    languageOptions: { sourceType: 'commonjs', ecmaVersion: 'latest', globals: { ...globals.node } },
    rules: { ...js.configs.recommended.rules, 'no-unused-vars': unused, 'no-empty': ['error', { allowEmptyCatch: true }], 'no-control-regex': 'off' },
  },

  // Interfaccia (React) e librerie condivise: moduli per il browser.
  {
    files: ['src/**/*.{js,jsx}'],
    plugins: { react, 'react-hooks': reactHooks },
    languageOptions: { sourceType: 'module', ecmaVersion: 'latest', parserOptions: { ecmaFeatures: { jsx: true } }, globals: { ...globals.browser } },
    rules: {
      ...js.configs.recommended.rules,
      'no-unused-vars': unused,
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-control-regex': 'off',
      'react/jsx-uses-vars': 'error',
      'react-hooks/rules-of-hooks': 'error',
      // Avviso, non errore: in questo codice molti effetti e callback leggono ref o setter stabili di proposito.
      'react-hooks/exhaustive-deps': 'warn',
    },
  },

  // File di configurazione alla radice.
  {
    files: ['*.config.js'],
    languageOptions: { sourceType: 'module', ecmaVersion: 'latest', globals: { ...globals.node } },
    rules: { ...js.configs.recommended.rules },
  },
]
