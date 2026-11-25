// Greetings, thanks and "got it" messages that ask nothing about the lesson (M5-04).
// The classroom answers these naturally instead of treating them as a question about the exercise.
const courtesy = [
  '老师好',
  '大家好',
  '早上好',
  '下午好',
  '晚上好',
  '你好',
  '您好',
  '哈喽',
  '哈啰',
  '嗨',
  'hello',
  'hey',
  'hi',
  '在吗',
  '在不在',
  '老师',
  '助教',
  '谢谢',
  '多谢',
  '感谢',
  '谢啦',
  '好的',
  '好滴',
  '好',
  '嗯+',
  '哦+',
  '噢+',
  '喔+',
  'okay',
  'ok',
  '收到',
  '明白了?',
  '懂了',
  '知道了',
  '了解了?',
  '辛苦了?',
  '啦',
  '呀',
  '啊',
];
const pattern = new RegExp('^(?:(?:' + courtesy.join('|') + ')[\\s,，.。!！~～、?？]*)+$', 'iu');

/** True when the whole message is short courtesy with no question about the lesson in it. */
export function isSmallTalk(message: string) {
  const text = message.trim();
  return text.length > 0 && text.length <= 20 && pattern.test(text);
}
