import { expect, it } from 'vitest';
import { projectPlanVersion, versionLabel } from './config-version';

it('names shared role versions and hides the internal ID of project plan versions', () => {
  const plan = projectPlanVersion('fedf7688-3d95-4878-9109-76ae4a1eb238');
  expect(versionLabel('rubric', '0.3.0')).toBe('评价规则 0.3.0');
  expect(versionLabel('questions', '0.3.0')).toBe('题目版本 0.3.0');
  expect(versionLabel('role', '0.3.0')).toBe('岗位配置 0.3.0');
  expect(versionLabel('rubric', plan)).toBe('项目专属评价要点');
  expect(versionLabel('questions', plan)).toBe('项目专属题目');
  expect(versionLabel('role', plan)).toBe('项目专属准备路线');
  for (const kind of ['rubric', 'questions', 'role'] as const)
    expect(versionLabel(kind, plan)).not.toContain('fedf7688');
});
