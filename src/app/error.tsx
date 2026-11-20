'use client';
import { PageError } from '@/components/common/page-error';
export default function ErrorBoundary({ retry }: { retry: () => void }) {
  return <PageError retry={retry} />;
}
