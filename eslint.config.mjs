import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import prettier from 'eslint-config-prettier/flat';

// ---------------------------------------------------------------------------
// Architecture boundaries (see docs/architecture.md, section "分层与依赖方向").
// ESLint replaces (does not merge) rule options when several config objects
// match one file, so every scope below lists its complete set of restrictions.
// ---------------------------------------------------------------------------

const EVAL_DATA = {
  group: ['**/eval', '**/eval/**'],
  message: '运行时代码不得读取评测数据、标注或隐藏事实（见 eval/AGENTS.md）。',
};

const PROVIDER_SDK_PATTERNS = {
  group: ['openai/*', '@ai-sdk/*', '@anthropic-ai/*', '@google/genai', '@google/genai/*'],
  message: '模型/语音服务商 SDK 只能在 src/server/ai 或 src/server/speech 适配层中使用。',
};
const PROVIDER_SDK_PATHS = ['openai', 'ai'].map((name) => ({
  name,
  message: '模型/语音服务商 SDK 只能在 src/server/ai 或 src/server/speech 适配层中使用。',
}));

const DB_PATTERNS = {
  group: ['@/server/db', '@/server/db/**', 'drizzle-orm/*'],
  message: '页面、路由和组件不得直接访问数据库，请调用 src/server/services。',
};
const DB_PATHS = ['drizzle-orm', 'pg'].map((name) => ({
  name,
  message: '页面、路由和组件不得直接访问数据库，请调用 src/server/services。',
}));

const ANY_SERVER = {
  group: ['@/server', '@/server/**'],
  message:
    '客户端/同构代码不得导入服务端模块，数据请通过 props、route handler 或 server action 传入。',
};

const NEXT_PATTERNS = {
  group: ['next/*', '@/server/next', '@/server/next/**'],
  message:
    'src/server 核心代码需在 worker、脚本和测试中运行，只有 src/server/next 可以依赖 Next.js。',
};
const NEXT_PATHS = [
  {
    name: 'next',
    message:
      'src/server 核心代码需在 worker、脚本和测试中运行，只有 src/server/next 可以依赖 Next.js。',
  },
];

/** Build a restricted-imports rule entry from a list of restriction sets. */
function restrict({ patterns = [], paths = [] }) {
  return { '@typescript-eslint/no-restricted-imports': ['error', { patterns, paths }] };
}

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  prettier,
  globalIgnores([
    '.next/**',
    'out/**',
    'build/**',
    'coverage/**',
    'next-env.d.ts',
    '.data/**',
    'eval/runs/**',
  ]),

  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      'no-console': ['warn', { allow: ['warn', 'error', 'info'] }],
    },
  },

  // Default for everything under src/ (app routes, proxy.ts, instrumentation.ts, ...).
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: restrict({
      patterns: [EVAL_DATA, PROVIDER_SDK_PATTERNS, DB_PATTERNS],
      paths: [...PROVIDER_SDK_PATHS, ...DB_PATHS],
    }),
  },
  // UI components and hooks: no server code at all.
  {
    files: ['src/components/**/*.{ts,tsx}', 'src/hooks/**/*.{ts,tsx}', 'src/lib/**/*.{ts,tsx}'],
    rules: restrict({
      patterns: [EVAL_DATA, PROVIDER_SDK_PATTERNS, DB_PATTERNS, ANY_SERVER],
      paths: [...PROVIDER_SDK_PATHS, ...DB_PATHS],
    }),
  },
  // Server core: framework-agnostic, no provider SDKs.
  {
    files: ['src/server/**/*.{ts,tsx}'],
    ignores: ['src/server/next/**', 'src/server/ai/**', 'src/server/speech/**'],
    rules: restrict({
      patterns: [EVAL_DATA, PROVIDER_SDK_PATTERNS, NEXT_PATTERNS],
      paths: [...PROVIDER_SDK_PATHS, ...NEXT_PATHS],
    }),
  },
  // Provider adapters: may use vendor SDKs, still framework-agnostic.
  {
    files: ['src/server/ai/**/*.{ts,tsx}', 'src/server/speech/**/*.{ts,tsx}'],
    rules: restrict({ patterns: [EVAL_DATA, NEXT_PATTERNS], paths: NEXT_PATHS }),
  },
  // Next.js glue inside the server tree (session cookies, route helpers).
  {
    files: ['src/server/next/**/*.{ts,tsx}'],
    rules: restrict({ patterns: [EVAL_DATA, PROVIDER_SDK_PATTERNS], paths: PROVIDER_SDK_PATHS }),
  },
]);

export default eslintConfig;
