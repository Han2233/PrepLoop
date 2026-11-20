import { BookOpen } from 'lucide-react';
import Link from 'next/link';
import { EmptyState } from '@/components/common/page-state';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

export default function LearningPage() {
  return (
    <>
      <h1 className="text-heading font-semibold">学习空间</h1>
      <Card>
        <EmptyState
          icon={BookOpen}
          title="短课与练习"
          description="课程功能开放后，可从准备项目的学习清单进入短课。"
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
