import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { Brand } from '@/components/common/brand';
import { IntakeComposer } from '@/components/projects/intake-composer';
import { Button } from '@/components/ui/button';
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
        <IntakeComposer />
      </main>
    </>
  );
}
