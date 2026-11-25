import { describe, expect, it } from 'vitest';
import { isSmallTalk } from './small-talk';

describe('isSmallTalk', () => {
  it.each([
    '你好',
    '您好！',
    '老师好~',
    'Hi',
    'hello 老师',
    '谢谢老师！',
    '好的，谢谢',
    '嗯嗯',
    'OK',
    '明白了',
    '收到。',
    '在吗？',
  ])('treats %s as courtesy', (message) => {
    expect(isSmallTalk(message)).toBe(true);
  });
  it.each([
    '你好，PARTITION BY 和 GROUP BY 是一回事吗？',
    '为什么？',
    '不懂',
    '能再举个例子吗',
    '提示一下',
    '明白了吗',
    'history',
    '谢谢老师，那提交以后缓存为什么还是旧价？',
    '',
    '   ',
  ])('keeps %s as a question about the lesson', (message) => {
    expect(isSmallTalk(message)).toBe(false);
  });
});
