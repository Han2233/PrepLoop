'use client';
import Link from 'next/link';
import { useTransition } from 'react';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { ErrorState } from './page-state';

export function PageError({ retry }: { retry: () => void }) {
  const [pending, startTransition] = useTransition();
  return (
    <main className="mx-auto grid w-full max-w-md flex-1 content-center px-6 py-10">
      <Card>
        <ErrorState
          heading="h1"
          title="页面暂时无法加载"
          description="请再试一次，或返回首页。"
          action={
            <div className="flex flex-wrap gap-2">
              <Button disabled={pending} onClick={() => startTransition(retry)}>
                {pending ? '正在重试…' : '重新加载'}
              </Button>
              <Button asChild variant="secondary">
                <Link prefetch={false} href="/">
                  返回首页
                </Link>
              </Button>
            </div>
          }
        />
      </Card>
    </main>
  );
}
