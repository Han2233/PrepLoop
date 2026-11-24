import { renderToStaticMarkup as render } from 'react-dom/server';
import { expect, it } from 'vitest';
import { IntakeDocumentsReview } from './intake-documents-review';

const projectId = '00000000-0000-4000-8000-000000000001';
const path = '/projects/' + projectId + '/documents/';

it('asks to check an excerpt and offers to save an unrecognised document from the goal', () => {
  const html = render(
    <IntakeDocumentsReview
      projectId={projectId}
      states={{ resume: 'from_goal', job_description: 'missing' }}
      goalMayContain
      documents={[{ kind: 'resume', versionNo: 1, preview: '练习用简历：李同学' }]}
    />,
  );
  expect(html).toContain('简历 · 已从目标中摘录 V1');
  expect(html).toContain('练习用简历：李同学');
  expect(html).toContain('href="' + path + 'resume?from=goal"');
  expect(html).toContain('用目标原文补全');
  expect(html).toContain('岗位描述 · 没有从目标中识别出来');
  expect(html).toContain('准备清单无法对照岗位要求');
  expect(html).toContain('href="' + path + 'job_description?from=goal"');
  expect(html).toContain('从目标原文补存');
});

it('confirms saved versions and does not offer the goal when it is too short to hold one', () => {
  const html = render(
    <IntakeDocumentsReview
      projectId={projectId}
      states={{ resume: 'provided', job_description: 'missing' }}
      goalMayContain={false}
      documents={[{ kind: 'resume', versionNo: 2, preview: '' }]}
    />,
  );
  expect(html).toContain('简历 · 已保存 V2');
  expect(html).toContain('岗位描述 · 尚未添加');
  expect(html).toContain('上传或粘贴岗位描述');
  expect(html).not.toContain('from=goal');
});
