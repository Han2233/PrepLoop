import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { SpeakBackFinale } from './speak-back-finale';

it('renders top-3 interview trap cards, 60s speak-back textarea, and practice link', () => {
  const html = renderToStaticMarkup(
    <SpeakBackFinale
      lessonId="lesson-123"
      practiceHref="/projects/proj-1/interviews"
      traps={[
        {
          trapQuestion: '如果目标指标和体验指标冲突，你怎么拍板？',
          weakAnswer: '看老板怎么定。',
          strongAnswer: '先设定体验底线阈值，在底线之上做分层实验并约定复盘周期。',
          why: '考察跨目标权衡与边界意识。',
        },
        {
          trapQuestion: '需求延期一半时怎么办？',
          weakAnswer: '加班赶完。',
          strongAnswer: '拆出核心路径先交付，非关键项后置并提前对齐预期。',
          why: '考察范围控制与沟通能力。',
        },
      ]}
      drill={{
        prompt: '用 60 秒复述一次你在资源受限时的取舍过程。',
        keySignals: ['明确硬约束', '给出取舍标准', '复盘结果'],
        sampleStrongAnswer: '当时上线窗口固定，我先锁死核心转化路径，把次要配置延后一周。',
      }}
    />,
  );
  expect(html).toContain('面试官高频坑题');
  expect(html).toContain('如果目标指标和体验指标冲突，你怎么拍板？');
  expect(html).toContain('需求延期一半时怎么办？');
  expect(html).toContain('60 秒口述复述');
  expect(html).toContain('用 60 秒复述一次你在资源受限时的取舍过程。');
  expect(html).toContain('核对口述要点');
  expect(html).toContain('去同题实战 / 复测');
  expect(html).toContain('/projects/proj-1/interviews');
});
