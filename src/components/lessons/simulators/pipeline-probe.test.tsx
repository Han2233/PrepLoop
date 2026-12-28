import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { PipelineProbeDiagram } from '@/lib/interactive-lesson';
import { PipelineProbe } from './pipeline-probe';

const spec: PipelineProbeDiagram = {
  kind: 'pipeline_probe',
  title: '活动转化漏斗排查',
  stages: [
    { id: 'entry', label: '入口点击', role: '引导进入活动页' },
    { id: 'form', label: '信息填写', role: '校验并提交基础资料' },
    { id: 'confirm', label: '结果确认', role: '展示提交成功反馈' },
  ],
  scenarios: [
    {
      id: 'drop',
      label: '提交率下降',
      symptom: '入口流量稳定，但最终确认数明显下滑。',
      culpritStageId: 'form',
      diagnosis: '表单增加了额外必填项导致用户中途离开。',
      hops: [
        { stageId: 'entry', status: 'ok', input: '1000 曝光', output: '450 进入表单' },
        { stageId: 'form', status: 'dropped', input: '450 进入表单', output: '80 完成提交' },
        { stageId: 'confirm', status: 'ok', input: '80 完成提交', output: '79 确认成功' },
      ],
    },
  ],
  caption: '',
};

it('renders stages, symptom, hop I/O, and hides diagnosis until learner guesses', () => {
  const html = renderToStaticMarkup(<PipelineProbe diagram={spec} />);
  expect(html).toContain('活动转化漏斗排查');
  expect(html).toContain('入口流量稳定，但最终确认数明显下滑。');
  expect(html).toContain('入口点击');
  expect(html).toContain('信息填写');
  expect(html).toContain('1000 曝光');
  expect(html).toContain('定位为问题环节');
  expect(html).not.toContain('表单增加了额外必填项导致用户中途离开。');
});
