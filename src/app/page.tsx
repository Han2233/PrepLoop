import { ArrowRight, BookOpen, Headphones, MessagesSquare, Repeat2 } from 'lucide-react';
import Link from 'next/link';
import { Brand } from '@/components/common/brand';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

const steps = [
  { icon: BookOpen, title: '面试前学习', description: '按目标岗位梳理准备要点。' },
  { icon: MessagesSquare, title: '模拟面试', description: '用完整回答练习提问与追问。' },
  { icon: Headphones, title: '录音复盘', description: '对照原话查看反馈依据。' },
  { icon: Repeat2, title: '针对性复测', description: '重新回答，检查补强后的变化。' },
];

export default function Home() {
  return (
    <>
      <header className="border-border bg-card border-b">
        <div className="mx-auto flex max-w-[1240px] items-center justify-between gap-3 px-6 py-3">
          <Brand />
          <Button asChild variant="ghost">
            <Link href="/account">查看我的账户</Link>
          </Button>
        </div>
      </header>
      <main className="mx-auto grid w-full max-w-[1240px] content-start gap-6 px-6 py-8">
        <div className="grid gap-2">
          <h1 className="text-heading font-semibold">面试练习室</h1>
          <p className="text-body text-muted-foreground">
            围绕一个目标岗位，准备面试、复盘回答，再练一次。
          </p>
          <Button asChild className="mt-2 justify-self-start">
            <Link href="/projects">
              进入工作区
              <ArrowRight aria-hidden />
            </Link>
          </Button>
        </div>
        <section id="practice" className="grid scroll-mt-4 gap-3">
          <h2 className="text-title font-semibold">练习流程</h2>
          <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map(({ icon: Icon, title, description }) => (
              <li key={title}>
                <Card className="grid h-full gap-2">
                  <Icon aria-hidden className="text-primary-soft-foreground size-5" />
                  <h3 className="text-title font-semibold">{title}</h3>
                  <p className="text-meta text-muted-foreground">{description}</p>
                </Card>
              </li>
            ))}
          </ol>
        </section>
      </main>
    </>
  );
}
