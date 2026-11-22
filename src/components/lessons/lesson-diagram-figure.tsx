'use client';

import { ZoomIn, ZoomOut } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { Button } from '../ui/button';

// The server supplies the rendered content. Zoom only changes the reading viewport.
export function LessonDiagramFigure({
  children,
  width,
  caption,
}: {
  children: ReactNode;
  width: number;
  caption: string;
}) {
  const [enlarged, setEnlarged] = useState(false);
  const viewportId = useId();
  return (
    <figure id="lesson-diagram" className="grid min-w-0 gap-2">
      <div
        id={viewportId}
        role="region"
        aria-label="图示浏览区域"
        tabIndex={enlarged ? 0 : undefined}
        className={
          enlarged
            ? 'border-border rounded-item max-h-[65svh] overflow-auto overscroll-contain border'
            : 'border-border rounded-item overflow-hidden border'
        }
      >
        <div
          className="mx-auto min-w-0"
          style={enlarged ? { width, zoom: 1.5 } : { maxWidth: width }}
        >
          {children}
        </div>
      </div>
      <figcaption className="text-meta text-muted-foreground flex items-start justify-between gap-3">
        <span className="min-w-0 leading-relaxed">{caption}</span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-controls={viewportId}
          aria-pressed={enlarged}
          onClick={() => setEnlarged(!enlarged)}
        >
          {enlarged ? <ZoomOut aria-hidden /> : <ZoomIn aria-hidden />}
          {enlarged ? '适应页面' : '放大图示'}
        </Button>
      </figcaption>
    </figure>
  );
}
