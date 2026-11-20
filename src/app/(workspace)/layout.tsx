import type { ReactNode } from 'react';
import { WorkspaceHeader } from '@/components/common/workspace-header';
import { requireOwner } from '@/server/next/auth';

export default async function WorkspaceLayout({ children }: { children: ReactNode }) {
  await requireOwner();
  return (
    <>
      <a
        href="#workspace-content"
        className="focus:bg-card focus:text-meta sr-only focus:not-sr-only focus:p-3"
      >
        跳到主要内容
      </a>
      <WorkspaceHeader />
      <main
        id="workspace-content"
        className="mx-auto grid w-full max-w-[1240px] content-start gap-4 px-6 py-6"
      >
        {children}
      </main>
    </>
  );
}
