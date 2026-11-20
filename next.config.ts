import type { NextConfig } from 'next';

// cacheComponents / partialPrefetching are intentionally left off:
// nearly every page is per-user and reads the session. See docs/decisions/0002-tech-stack.md.
const nextConfig: NextConfig = {
  devIndicators: false,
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
