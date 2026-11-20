import { FileQuestionMark } from 'lucide-react';
import Link from 'next/link';
import { Brand } from '@/components/common/brand';
import { EmptyState } from '@/components/common/page-state';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

export default function NotFound() {
  return (
    <main className="mx-auto grid w-full max-w-md flex-1 content-center gap-4 px-6 py-10">
      <div>
        <Brand />
      </div>
      <Card>
        <EmptyState
          heading="h1"
          icon={FileQuestionMark}
          title="页面不存在"
          description="请检查链接，或返回首页重新进入。"
          action={
            <Button asChild>
              <Link href="/">返回首页</Link>
            </Button>
          }
        />
      </Card>
    </main>
  );
}
