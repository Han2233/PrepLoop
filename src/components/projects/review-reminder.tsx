'use client';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Clock3 } from 'lucide-react';
import { Button } from '../ui/button';

function subscribe(notify: () => void) {
  window.addEventListener('storage', notify);
  return () => window.removeEventListener('storage', notify);
}
function remember(key: string, reviewId: string) {
  try {
    localStorage.setItem(key, reviewId);
  } catch {
    /* Storage may be disabled. */
  }
}

/** Only the learner's explicit choice silences this report, not a visit to the project page. */
export function ReviewReminder({
  projectId,
  reviewId,
  finished = false,
  children,
  fallback,
  allowLater = false,
}: {
  projectId: string;
  reviewId: string;
  finished?: boolean;
  children: ReactNode;
  fallback: ReactNode;
  allowLater?: boolean;
}) {
  const key = 'preploop:later:' + projectId;
  const [later, setLater] = useState(false);
  const saved = useSyncExternalStore(
    subscribe,
    () => {
      try {
        return localStorage.getItem(key) === reviewId;
      } catch {
        return false;
      }
    },
    () => false,
  );
  useEffect(() => {
    if (finished) remember(key, reviewId);
  }, [key, reviewId, finished]);
  if (finished || later || saved) return fallback;
  if (!allowLater) return children;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-3 [&>div]:contents">
      {children}
      <Button
        type="button"
        variant="soft"
        onClick={() => {
          remember(key, reviewId);
          setLater(true);
        }}
      >
        <Clock3 aria-hidden />
        稍后再看
      </Button>
    </div>
  );
}
