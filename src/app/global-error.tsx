'use client';
import { PageError } from '@/components/common/page-error';
import './globals.css';
export default function GlobalError({ retry }: { retry: () => void }) {
  return (
    <html lang="zh-CN">
      <body className="flex min-h-screen flex-col">
        <PageError retry={retry} />
      </body>
    </html>
  );
}
