import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { demoReference } from './cache-scenario';
import { DemoExperience } from './demo-experience';

it('opens the public preview at an interactive lesson and keeps review for later', () => {
  const markup = renderToStaticMarkup(<DemoExperience />);
  expect(markup).toContain('这里使用预设内容，作答只留在当前页面');
  expect(markup).toContain('先读，再提交');
  expect(markup).toContain('先提交，再读');
  expect(markup).toContain('去模拟面试');
  expect(markup).not.toContain(demoReference);
});

it('starts on the sample question when entered from a direct question link', () => {
  const markup = renderToStaticMarkup(<DemoExperience startAtQuestion />);
  expect(markup).toContain('哪一个更接近你的判断');
  expect(markup).toContain('先看短课');
  expect(markup).not.toContain('交换事件顺序');
  expect(markup).not.toContain(demoReference);
});
