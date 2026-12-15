const { FlatCompat } = require('@eslint/eslintrc');
const next = require('@next/eslint-plugin-next');
const hooks = require('eslint-plugin-react-hooks');

const compat = new FlatCompat({ baseDirectory: __dirname });

module.exports = [
  { ignores: ['.next/**', 'node_modules/**'] },
  ...compat.config({
    parser: '@typescript-eslint/parser',
    parserOptions: { ecmaFeatures: { jsx: true }, sourceType: 'module' },
    env: { browser: true, es2021: true, node: true },
    extends: [
      'plugin:react/recommended',
      'plugin:react/jsx-runtime',
      'plugin:@typescript-eslint/recommended',
      'plugin:prettier/recommended'
    ],
    settings: { react: { version: 'detect' } }
  }),
  {
    files: ['**/*.{js,cjs,mjs,jsx,ts,tsx}'],
    plugins: { '@next/next': next, 'react-hooks': hooks },
    rules: {
      ...next.configs.recommended.rules,
      ...next.configs['core-web-vitals'].rules,
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      'react/jsx-uses-react': 'error',
      'react/no-unknown-property': ['error', { ignore: ['jsx', 'global'] }],
      'prettier/prettier': ['error', { endOfLine: 'auto' }],
      '@next/next/no-img-element': 'off'
    }
  }
];
