import { expect, it } from 'vitest';
import { internetRole, targetSignal } from './internet-role';

it.each([
  '给酒店前台做数字产品的产品经理',
  '教师平台产品经理',
  '给护士做排班软件的前端工程师',
  '游戏后端开发',
  '数据分析实习生',
  'AI 应用开发',
  '产品经理',
  'B 端产品设计师',
  'SRE',
  'Site Reliability Engineer',
  'Android Developer',
  'Growth Product Manager',
  '广告投放优化师',
  '电商运营',
  'SaaS 客户成功',
  '内容安全策略',
  '前端工程师',
  '算法工程师',
  '想从咖啡烘焙师转行做后端开发',
  '我想应聘餐饮 SaaS 产品经理',
])('recognizes the digital job itself in %s', (text) => {
  expect(internetRole(text)).toBe('internet');
});

it.each([
  '互联网公司HR',
  '咖啡烘焙师',
  '酒店前台',
  '互联网公司的财务会计',
  '互联网公司的行政专员',
  '门店运营经理',
  '幼儿园教师',
  '动画配音导演',
  '建筑设计师',
  '互联网公司招聘专员',
  'Coffee Roaster',
  '从后端开发转行做厨师',
  '想应聘采购专员，会用数据分析工具',
])('declines a non-internet job despite the employer or prior skills in %s', (text) => {
  expect(internetRole(text)).toBe('outside');
});

it('uses a replacement JD before the old goal, with no positive signal from the employer alone', () => {
  expect(targetSignal('后端工程师', '目标岗位：蛋糕烘焙师。会用电商平台。')).toBe('outside');
  expect(targetSignal('之前做行政专员', '职位：前端开发')).toBe('internet');
  expect(internetRole('用户多的互联网公司')).toBe('unknown');
  expect(internetRole('面试准备')).toBe('unknown');
  expect(targetSignal('准备后端面试', '在团队中协作交付')).toBe('internet');
  expect(targetSignal('岗位：后端开发\n简历：曾任酒店前台', '')).toBe('internet');
});
