// Frontend lint gate.
//
// The backend has had a zero-warning ESLint ratchet for a while; the 200K-line
// React app had none. This config starts with the rules that catch real runtime
// bugs (Rules of Hooks, duplicate keys, unreachable code, invalid regexes)
// while the noisiest stylistic/type-aware rules are deliberately left off so
// the gate can run at --max-warnings 0 on the existing tree. Tighten it as a
// ratchet; do not add blanket disables for whole directories.
module.exports = {
  root: true,
  env: {
    browser: true,
    es2022: true,
    node: true,
  },
  parser: '@typescript-eslint/parser',
  parserOptions: {
    ecmaVersion: 'latest',
    sourceType: 'module',
    ecmaFeatures: { jsx: true },
  },
  plugins: ['@typescript-eslint', 'react-hooks'],
  extends: [
    'eslint:recommended',
    'plugin:@typescript-eslint/recommended',
    'plugin:react-hooks/recommended',
  ],
  ignorePatterns: [
    'node_modules/',
    'dist/',
    'functions/',
    'public/',
    'brand/',
    'marketing/',
    'content/',
    'docs/',
    'data/',
    'scripts/',
    'src/**/*.test.ts',
    'src/**/*.test.tsx',
    '*.config.js',
    '*.config.ts',
    'generate-routes.cjs',
  ],
  rules: {
    // TypeScript resolves identifiers; eslint's no-undef misfires on types.
    'no-undef': 'off',
    'no-unused-vars': 'off',
    '@typescript-eslint/no-unused-vars': 'off',
    '@typescript-eslint/no-explicit-any': 'off',
    '@typescript-eslint/no-non-null-assertion': 'off',
    '@typescript-eslint/ban-ts-comment': 'off',
    '@typescript-eslint/no-empty-object-type': 'off',
    '@typescript-eslint/no-require-imports': 'off',
    // Existing intentional patterns, not bugs.
    'no-empty': 'off',
    'no-constant-condition': 'off',
    'no-useless-escape': 'off',
    'no-control-regex': 'off',
    'no-prototype-builtins': 'off',
    'no-case-declarations': 'off',
    // Effect dependency correctness needs a separate review pass; enabling it
    // here would create hundreds of unactionable warnings.
    'react-hooks/exhaustive-deps': 'off',
    // This one is non-negotiable: a hook called conditionally can crash React.
    'react-hooks/rules-of-hooks': 'error',
  },
};