import { describe, expect, it } from 'vitest';
import { interviewLibraryAngles, selectInterviewLibraryAngles } from './interview-library';

describe('interview library', () => {
  it('contains distinct, versioned angles with a stated source', () => {
    expect(interviewLibraryAngles.length).toBeGreaterThanOrEqual(105);
    expect(new Set(interviewLibraryAngles.map((angle) => angle.id)).size).toBe(
      interviewLibraryAngles.length,
    );
    expect(interviewLibraryAngles.every((angle) => angle.source === 'PrepLoop')).toBe(true);
  });

  it.each([
    ['实验室助理', '样品检验与仪器校准', 'quality'],
    ['Procurement Specialist', 'Compare supplier turnaround', 'purchasing'],
    ['客户成功经理', '处理重点客户工单与续约', 'support'],
    ['AI 应用工程师', '维护知识库与检索增强链路', 'ai'],
    ['后端开发工程师', '维护服务接口和数据库', 'software'],
    ['招聘专员', '维护招聘漏斗和面试排期', 'recruiting'],
    ['销售顾问', '梳理销售线索与报价', 'sales'],
    ['教师', '负责备课及作业批改', 'education'],
    ['行政专员', '处理会议室排期和访客登记', 'administration'],
    ['本地化项目专员', '维护术语表和译审', 'translation'],
    ['记者', '采访、审稿和定稿', 'media'],
    ['门店管理实习', '组织店员闭店交接', 'retail'],
    ['工艺工程师', '维护产线节拍', 'manufacturing'],
    ['配送调度员', '追踪运单和配送异常', 'dispatch'],
    ['供应链专员', '管理仓储与库存盘点', 'supply'],
    ['未知职位', '审核费用凭证并配合月结', 'finance'],
  ])('picks angles for %s using role and duty', (roleName, duty, family) => {
    const angles = selectInterviewLibraryAngles({ roleName, duty });
    expect(angles.map((angle) => angle.family)).toEqual([family, family, family]);
  });

  it('can rotate used angles and falls back to shared work decisions', () => {
    const input = { roleName: '活动运营', duty: '负责活动投放', limit: 3 };
    const first = selectInterviewLibraryAngles(input);
    const next = selectInterviewLibraryAngles({
      ...input,
      usedIds: first.map(({ id }) => id),
    });
    expect(next.map((angle) => angle.family)).toEqual(['operations', 'operations', 'general']);
    expect(
      selectInterviewLibraryAngles({ roleName: '开孔工', duty: '根据图纸加工' })[0]?.family,
    ).toBe('general');
  });

  it('does not match embedded English acronyms as independent words', () => {
    expect(
      selectInterviewLibraryAngles({ roleName: 'Unknown', duty: 'Set campaign targets' })[0],
    ).toMatchObject({ family: 'general' });
  });
});
