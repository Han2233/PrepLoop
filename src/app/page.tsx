import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { ArrowRight, BookOpen, MessageSquareText } from 'lucide-react';
import { Brand } from '@/components/common/brand';
import { IntakeComposer } from '@/components/projects/intake-composer';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { getOwnerContext } from '@/server/next/auth';
export default async function Home() {
  if (await getOwnerContext(await headers())) redirect('/projects');
  return (
    <>
      <header className="border-border-subtle border-b">
        <div className="mx-auto flex max-w-[1240px] items-center justify-between px-6 py-3">
          <Brand />
          <Button asChild variant="ghost">
            <Link href="/login">登录</Link>
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-[1240px] px-6 py-8">
        <Card
          variant="raised"
          aria-labelledby="sample-title"
          className="mx-auto grid max-w-3xl gap-3 sm:px-7 sm:py-6"
        >
          <p className="text-meta text-primary-soft-foreground flex items-center gap-2 font-semibold">
            <MessageSquareText aria-hidden className="size-4" />
            后端试用 · 免登录
          </p>
          <h1 id="sample-title" className="text-heading font-semibold">
            先试一道后端题
          </h1>
          <p className="text-body">先删缓存，再提交新价格。后来的用户一定能看到新价吗？</p>
          <div className="flex flex-wrap gap-2">
            <Button asChild>
              <Link href="/demo?step=question">
                试答并看反馈 <ArrowRight aria-hidden />
              </Link>
            </Button>
            <Button asChild variant="soft">
              <Link href="/demo">
                <BookOpen aria-hidden /> 先看短课
              </Link>
            </Button>
          </div>
        </Card>
        <IntakeComposer />
      </main>
    </>
  );
}
