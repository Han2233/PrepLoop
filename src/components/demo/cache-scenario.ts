export const demoQuestion =
  '服务先删了商品价格的缓存，然后把数据库里的 100 元改成 120 元。数据库还没提交时，另一位用户来查价格。后续用户一定会看到 120 元吗？请按发生顺序解释。';

export const demoOrders = [
  {
    id: 'read-before-commit',
    label: '先读，再提交',
    events: ['删除价格缓存', '请求读库得到 100 元，并写回缓存', '数据库提交 120 元'],
    cachedPrice: 100,
    reason: '读请求查数据库时，新价格还没提交，读到的 100 元又被放进了缓存。',
  },
  {
    id: 'commit-before-read',
    label: '先提交，再读',
    events: ['删除价格缓存', '数据库提交 120 元', '请求读库得到 120 元，并写回缓存'],
    cachedPrice: 120,
    reason: '读请求查数据库时，新价格已经提交，这一次写回的是 120 元。',
  },
] as const;

export type DemoOrder = (typeof demoOrders)[number]['id'];

export const demoAnswers = [
  {
    id: 'can-be-stale',
    answer: '可能读到 100 元，因为第一次读库时数据库还没提交。',
    feedback:
      '这句话说明了为什么第一次能读到旧价格。再说清楚读请求会把旧价格写回缓存，才能解释之后的用户为什么也会读到 100 元。',
  },
  {
    id: 'must-be-fresh',
    answer: '一定能读到 120 元，因为旧缓存已经被删掉了。',
    feedback:
      '这句话提到了删除缓存。再往后想一步，缓存没命中时，读请求会去哪里取价格？如果当时新值还没提交，它会把哪个值放回缓存？',
  },
] as const;

export type DemoAnswer = (typeof demoAnswers)[number];
export const demoReference =
  '不一定。删除缓存后，读请求先去数据库查。新价格还没提交时，它拿到 100 元并写回缓存。数据库之后提交 120 元，但不会自动修改缓存，所以后续请求仍可能命中 100 元。';
