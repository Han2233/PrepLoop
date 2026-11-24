import { describe, expect, it } from 'vitest';
import { lessonPosition, positionLabel, positionPath } from './lesson-progress';

const steps = ['step-1', 'step-2', 'step-3'];

describe('lessonPosition', () => {
  it('counts the saved step among the lesson steps', () => {
    const position = lessonPosition(steps, 'step-2')!;
    expect(position).toEqual({ stepId: 'step-2', step: 2, total: 3, finished: false });
    expect(positionLabel(position)).toBe('第 2 / 3 步');
    expect(positionPath('p', 'l', position)).toBe('/projects/p/lessons/l?step=step-2');
  });

  it('treats the practice page as having read every step', () => {
    const position = lessonPosition(steps, 'practice')!;
    expect(positionLabel(position)).toBe('已读完 3 步');
    expect(positionPath('p', 'l', position)).toBe('/projects/p/lessons/l?step=practice#practice');
  });

  it('shows nothing for a missing or unknown position', () => {
    expect(lessonPosition(steps, null)).toBeNull();
    expect(lessonPosition(steps, 'step-9')).toBeNull();
    expect(lessonPosition([], 'practice')).toBeNull();
  });
});
