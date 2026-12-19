import Link from 'next/link';
import { Brand } from '@/components/common/brand';
import { DemoExperience } from '@/components/demo/demo-experience';
import { Button } from '@/components/ui/button';

export default async function DemoPage({ searchParams }: PageProps<'/demo'>) {
  const startAtQuestion = (await searchParams).step === 'question';
  return (
    <>
      <header className="border-border-subtle border-b">
        <div className="mx-auto flex max-w-[1240px] items-center justify-between gap-3 px-6 py-3">
          <Brand />
          <Button asChild variant="ghost" size="sm">
            <Link href="/">准备我的面试</Link>
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-[1240px] px-4 py-6 sm:px-6">
        <DemoExperience startAtQuestion={startAtQuestion} />
      </main>
    </>
  );
}
