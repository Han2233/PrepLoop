import { AudioLines } from 'lucide-react';
import Link from 'next/link';

export function Brand({ href = '/' }: { href?: string }) {
  return (
    <Link
      aria-label="PrepLoop 面试练习室首页"
      href={href}
      className="text-title inline-flex min-h-9 shrink-0 items-center gap-2.5 font-semibold tracking-tight"
    >
      <span className="bg-primary text-primary-foreground flex size-8 items-center justify-center rounded-full">
        <AudioLines aria-hidden className="size-5" strokeWidth={2.2} />
      </span>
      PrepLoop
    </Link>
  );
}
