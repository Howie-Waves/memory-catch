// @ts-check
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

/**
 * Architecture boundaries are enforced here (see docs/architecture.md):
 *   contract ← client ← web / extension      contract ← core ← server
 * and inside the web app: view → model → shared/api, never the other way.
 */
const pkg = (names, message) => ({ group: names.map((n) => `@memory-catch/${n}`), message });

const WEB_PACKAGE_RULE = pkg(['core', 'server', 'extension', 'extract'], 'The web UI talks to the service only through @memory-catch/client and the contract.');
const VIEW_RULES = [
  WEB_PACKAGE_RULE,
  { group: ['**/shared/api/*', '**/shared/api/**'], message: 'Views get data through features/*/model hooks, not the API directly.' },
];

export default tseslint.config(
  {
    ignores: ['**/dist/**', '**/node_modules/**', '.demo-data/**', 'e2e/.tmp/**', 'playwright-report/**', 'test-results/**', '**/*.mjs'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-control-regex': 'off',
    },
  },

  // ---- package boundaries ------------------------------------------------
  {
    files: ['packages/contract/src/**'],
    rules: { 'no-restricted-imports': ['error', { patterns: [{ group: ['@memory-catch/*'], message: 'The contract depends on nothing internal.' }] }] },
  },
  {
    files: ['packages/client/src/**'],
    rules: { 'no-restricted-imports': ['error', { patterns: [pkg(['core', 'server', 'web', 'extension', 'extract'], 'The client SDK depends only on the contract.')] }] },
  },
  {
    files: ['packages/extract/src/**'],
    rules: { 'no-restricted-imports': ['error', { patterns: [pkg(['core', 'server', 'web', 'extension', 'client'], 'extract is shared DOM logic; it depends only on the contract.')] }] },
  },
  {
    files: ['packages/core/src/**'],
    rules: { 'no-restricted-imports': ['error', { patterns: [pkg(['client', 'server', 'web', 'extension'], 'core is the domain layer: no HTTP, no UI.')] }] },
  },
  {
    files: ['apps/extension/src/**'],
    rules: { 'no-restricted-imports': ['error', { patterns: [pkg(['core', 'server', 'web'], 'The extension talks to the service only through the client SDK.')] }] },
  },
  {
    files: ['apps/web/src/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [WEB_PACKAGE_RULE] }],
      // the schemas pull in zod, which the browser has no use for
      '@typescript-eslint/no-restricted-imports': [
        'error',
        { paths: [{ name: '@memory-catch/contract', allowTypeImports: true, message: 'Import types only; values come from @memory-catch/contract/{constants,rules,presets}.' }] },
      ],
    },
  },

  // ---- web layering ------------------------------------------------------
  {
    files: ['apps/web/src/features/*/view/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: VIEW_RULES,
          paths: [
            {
              name: '@memory-catch/client',
              importNames: ['createApiClient', 'createHttp', 'streamChat', 'subscribeServerEvents', 'createBrowserBridge'],
              message: 'Views must not talk to the service or the extension directly; use a model hook.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['apps/web/src/features/*/model/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            WEB_PACKAGE_RULE,
            { group: ['**/view/*', '**/view/**', '**/shared/ui', '**/shared/ui/**'], message: 'Model hooks hold data and state only; no presentation.' },
          ],
        },
      ],
    },
  },
  {
    files: ['apps/web/src/shared/ui/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [WEB_PACKAGE_RULE, { group: ['**/features/**', '**/shared/api/**'], message: 'Design-system components are pure presentation.' }] },
      ],
    },
  },
);
