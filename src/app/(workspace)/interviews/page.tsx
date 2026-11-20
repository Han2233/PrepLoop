import { History } from 'lucide-react';
import Link from 'next/link';
import { EmptyState } from '@/components/common/page-state';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

export default function InterviewsPage() {
  return (
    <>
      <h1 className="text-heading font-semibold">面试记录</h1>
      <Card>
        <EmptyState
          icon={History}
          title="模拟面试与录音复盘"
          description="面试功能开放后，练习记录和复盘报告会在这里汇总。"
          action={
            <Button asChild variant="soft">
              <Link href="/projects">查看准备项目</Link>
            </Button>
          }
        />
      </Card>
    </>
  );
}
