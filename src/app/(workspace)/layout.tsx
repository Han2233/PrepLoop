import type { ReactNode } from 'react';
import { JobWatcherProvider } from '@/components/common/job-watcher';
import { WorkspaceHeader } from '@/components/common/workspace-header';
import { requireOwner } from '@/server/next/auth';
import { personalDeepSeekKeySuffix } from '@/server/services/deepseek-keys';
import { getEnv } from '@/server/env';

export default async function WorkspaceLayout({ children }: { children: ReactNode }) {
  const ctx = await requireOwner();
  const hasKey = Boolean(await personalDeepSeekKeySuffix(ctx));
  return (
    <JobWatcherProvider>
      <a
        href="#workspace-content"
        className="focus:bg-card focus:text-meta sr-only focus:not-sr-only focus:p-3"
      >
        跳到主要内容
      </a>
      <WorkspaceHeader
        keyNotice={hasKey ? undefined : getEnv().AI_PROVIDER === 'fake' ? 'demo' : 'missing'}
      />
      <main
        id="workspace-content"
        className="mx-auto grid w-full max-w-[1240px] content-start gap-3 px-3 py-3 sm:gap-5 sm:px-6 sm:py-5"
      >
        {children}
      </main>
    </JobWatcherProvider>
  );
}
