import type { NextConfig } from 'next';

// cacheComponents / partialPrefetching are intentionally left off:
// nearly every page is per-user and reads the session. See docs/decisions/0002-tech-stack.md.
const documentAssets = [
  './node_modules/pdfjs-dist/package.json',
  './node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs',
  './node_modules/pdfjs-dist/cmaps/*',
  './node_modules/pdfjs-dist/standard_fonts/*',
  './node_modules/.pnpm/pdfjs-dist@*/node_modules/@napi-rs/canvas/package.json',
  './node_modules/.pnpm/@napi-rs+canvas*/node_modules/@napi-rs/canvas*/**/*',
];

const nextConfig: NextConfig = {
  output: 'standalone',
  devIndicators: false,
  serverExternalPackages: ['pdfjs-dist'],
  outputFileTracingIncludes: {
    '/api/projects/*/lessons': ['./content/roles/*/*.yaml', './content/knowledge-cards/**/*.md'],
    '/api/projects/*/recordings/*': ['./content/roles/*/*.yaml'],
    '/projects{,/**}': ['./content/roles/*/*.yaml'],
    '/projects': documentAssets,
    '/projects/*/documents/*': documentAssets,
  },
  experimental: { serverActions: { bodySizeLimit: '6mb' } },
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
};

export default nextConfig;
