import Link from 'next/link';

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-3 px-6 py-24">
      <h1 className="text-heading font-semibold tracking-tight">PrepLoop 面试练习室</h1>
      <p className="text-body text-muted-foreground">
        面试前学习、模拟面试、录音复盘与针对性补强。项目开发中。
      </p>
      <Link
        href="/account"
        className="bg-primary text-meta text-primary-foreground mt-2 inline-flex h-9 items-center self-start rounded-full px-5 font-medium"
      >
        我的账户
      </Link>
    </main>
  );
}
