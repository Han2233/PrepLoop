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

// ---------------------------------------------------------------------------
// Design tokens only (docs/frontend.md section 10): UI code must not hard-code
// colors. Use token classes such as bg-card / text-status-gap instead.
// ---------------------------------------------------------------------------
const PALETTE =
  'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose';
const COLOR_UTILITIES =
  'bg|text|border|ring|outline|fill|stroke|from|via|to|divide|decoration|shadow|accent|caret|placeholder';
const PALETTE_CLASS = `(^|\\s|:)(${COLOR_UTILITIES})(-[trblxyse])?-(${PALETTE})-(50|[1-9]00|950)`;
const ARBITRARY_COLOR = `(${COLOR_UTILITIES})(-[trblxyse])?-\\[(#|rgb|hsl|oklch|color)`;
const HEX_LITERAL = '^#[0-9a-fA-F]{3,8}$';
const DARK_COLOR_CLASS = `(^|\\s)dark:(${COLOR_UTILITIES})-`;
const TOKEN_MESSAGE =
  '界面颜色只能使用设计变量（见 docs/frontend.md）：不要写 hex、Tailwind 调色板类或任意颜色值。';
const DARK_MESSAGE =
  '颜色由设计变量自动切换深浅色，不要写 dark: 颜色类（见 docs/frontend.md 第 8 节）。';
const DESIGN_TOKENS_ONLY = {
  'no-restricted-syntax': [
    'error',
    { selector: `Literal[value=/${PALETTE_CLASS}/]`, message: TOKEN_MESSAGE },
    { selector: `TemplateElement[value.raw=/${PALETTE_CLASS}/]`, message: TOKEN_MESSAGE },
    { selector: `Literal[value=/${ARBITRARY_COLOR}/]`, message: TOKEN_MESSAGE },
    { selector: `TemplateElement[value.raw=/${ARBITRARY_COLOR}/]`, message: TOKEN_MESSAGE },
    { selector: `Literal[value=/${HEX_LITERAL}/]`, message: TOKEN_MESSAGE },
    { selector: `Literal[value=/${DARK_COLOR_CLASS}/]`, message: DARK_MESSAGE },
    { selector: `TemplateElement[value.raw=/${DARK_COLOR_CLASS}/]`, message: DARK_MESSAGE },
  ],
};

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
  // UI code: colors come from design tokens only.
  {
    files: [
      'src/app/**/*.{ts,tsx}',
      'src/components/**/*.{ts,tsx}',
      'src/hooks/**/*.{ts,tsx}',
      'src/lib/**/*.{ts,tsx}',
    ],
    rules: DESIGN_TOKENS_ONLY,
  },
]);

export default eslintConfig;
