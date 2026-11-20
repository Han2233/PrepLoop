import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dump } from 'js-yaml';
import { expect, it } from 'vitest';
import type { z } from 'zod';
import { createRoleConfigLoader, listRoleIds, loadRoleConfig } from './load-role-config';
import { roleConfigSchema } from './role-config';

type Documents = z.input<typeof roleConfigSchema>;

function example(): Documents {
  const skill = 'sample.area.topic';
  return {
    role: {
      roleId: 'sample',
      name: '示例岗位',
      version: '3',
      skills: [
        { areaId: 'area', title: '示例领域', topics: [{ skillId: skill, title: '示例主题' }] },
      ],
      followUpPolicy: { rules: [{ when: '需要澄清时', ask: '可以举例吗？' }] },
      lessonRequirements: ['包含一道练习题。'],
    },
    questions: {
      version: '2',
      questionTemplates: [
        {
          questionTemplateId: 'sample.q.first',
          prompt: '请说明你的做法。',
          skillIds: [skill],
          criterionIds: [skill + '.first'],
        },
      ],
    },
    rubric: {
      rubricVersion: '1',
      criteria: [
        { criterionId: skill + '.first', skillId: skill, description: '回答包含一个步骤。' },
      ],
    },
  };
}

it('preserves the bundle, question and rubric versions and defaults to two follow-ups', () => {
  const docs = example();
  expect(roleConfigSchema.parse(docs)).toMatchObject({
    roleId: 'sample',
    version: '3',
    questionsVersion: '2',
    rubricVersion: '1',
    followUpPolicy: { maxFollowUps: 2 },
  });
  docs.role.followUpPolicy.maxFollowUps = 0;
  docs.rubric.criteria[0]!.deprecated = true;
  expect(roleConfigSchema.parse(docs)).toMatchObject({
    followUpPolicy: { maxFollowUps: 0 },
    criteria: [{ deprecated: true }],
  });
});

const invalid: { name: string; change: (docs: Documents) => void; path: (string | number)[] }[] = [
  {
    name: 'duplicate area',
    change: (d) => d.role.skills.push(d.role.skills[0]!),
    path: ['role', 'skills', 1, 'areaId'],
  },
  {
    name: 'duplicate skill',
    change: (d) => d.role.skills[0]!.topics.push(d.role.skills[0]!.topics[0]!),
    path: ['role', 'skills', 0, 'topics', 1, 'skillId'],
  },
  {
    name: 'duplicate question',
    change: (d) => d.questions.questionTemplates.push(d.questions.questionTemplates[0]!),
    path: ['questions', 'questionTemplates', 1, 'questionTemplateId'],
  },
  {
    name: 'duplicate criterion',
    change: (d) => d.rubric.criteria.push(d.rubric.criteria[0]!),
    path: ['rubric', 'criteria', 1, 'criterionId'],
  },
  {
    name: 'skill listed twice in one question',
    change: (d) => d.questions.questionTemplates[0]!.skillIds.push('sample.area.topic'),
    path: ['questions', 'questionTemplates', 0, 'skillIds', 1],
  },
  {
    name: 'criterion listed twice in one question',
    change: (d) => d.questions.questionTemplates[0]!.criterionIds.push('sample.area.topic.first'),
    path: ['questions', 'questionTemplates', 0, 'criterionIds', 1],
  },
  {
    name: 'skill from a different area',
    change: (d) => {
      d.role.skills[0]!.areaId = 'other';
    },
    path: ['role', 'skills', 0, 'topics', 0, 'skillId'],
  },
  {
    name: 'question from a different role',
    change: (d) => {
      d.questions.questionTemplates[0]!.questionTemplateId = 'other.q.first';
    },
    path: ['questions', 'questionTemplates', 0, 'questionTemplateId'],
  },
  {
    name: 'unknown question skill',
    change: (d) => {
      d.questions.questionTemplates[0]!.skillIds[0] = 'sample.area.other';
    },
    path: ['questions', 'questionTemplates', 0, 'skillIds', 0],
  },
  {
    name: 'unknown question criterion',
    change: (d) => {
      d.questions.questionTemplates[0]!.criterionIds[0] = 'sample.area.topic.other';
    },
    path: ['questions', 'questionTemplates', 0, 'criterionIds', 0],
  },
  {
    name: 'unknown rubric skill',
    change: (d) => {
      d.rubric.criteria[0]!.skillId = 'sample.area.missing';
    },
    path: ['rubric', 'criteria', 0, 'skillId'],
  },
  {
    name: 'criterion with a different skill prefix',
    change: (d) => {
      d.rubric.criteria[0]!.criterionId = 'sample.area.other.first';
    },
    path: ['rubric', 'criteria', 0, 'criterionId'],
  },
  {
    name: 'criterion outside the question skills',
    change: (d) => {
      d.role.skills[0]!.topics.push({ skillId: 'sample.area.other', title: '其他主题' });
      d.questions.questionTemplates[0]!.skillIds = ['sample.area.other'];
    },
    path: ['questions', 'questionTemplates', 0, 'criterionIds', 0],
  },
  {
    name: 'negative follow-up limit',
    change: (d) => {
      d.role.followUpPolicy.maxFollowUps = -1;
    },
    path: ['role', 'followUpPolicy', 'maxFollowUps'],
  },
  {
    name: 'blank version',
    change: (d) => {
      d.rubric.rubricVersion = ' ';
    },
    path: ['rubric', 'rubricVersion'],
  },
];
it.each(invalid)('rejects $name and identifies its source field', ({ change, path }) => {
  const docs = example();
  change(docs);
  const result = roleConfigSchema.safeParse(docs);
  expect(result.success).toBe(false);
  expect(result.error?.issues.map((issue) => issue.path)).toContainEqual(path);
});

function sourcedExample(): Documents {
  const docs = example();
  docs.role.sources = [
    {
      sourceId: 'topic',
      kind: 'candidate_report',
      title: '示例选题',
      url: 'https://example.org/topic',
    },
    {
      sourceId: 'manual',
      kind: 'technical_reference',
      title: '示例资料',
      url: 'https://example.org/manual',
    },
  ];
  docs.questions.questionTemplates[0]!.inspirationIds = ['topic'];
  docs.rubric.criteria[0]!.referenceIds = ['manual'];
  return docs;
}

it('loads distinct interview and technical sources and preserves support for older roles', () => {
  expect(roleConfigSchema.parse(example()).sources).toBeUndefined();
  const role = roleConfigSchema.parse(sourcedExample());
  expect(role.sources?.map((item) => item.kind)).toEqual([
    'candidate_report',
    'technical_reference',
  ]);
  expect(role.questionTemplates[0]?.inspirationIds).toEqual(['topic']);
  expect(role.criteria[0]?.referenceIds).toEqual(['manual']);
});

const invalidSources: typeof invalid = [
  {
    name: 'duplicate catalog ID',
    change: (d) => d.role.sources!.push(d.role.sources![0]!),
    path: ['role', 'sources', 2, 'sourceId'],
  },
  {
    name: 'unknown interview source',
    change: (d) => {
      d.questions.questionTemplates[0]!.inspirationIds = ['unknown'];
    },
    path: ['questions', 'questionTemplates', 0, 'inspirationIds', 0],
  },
  {
    name: 'technical manual used as interview provenance',
    change: (d) => {
      d.questions.questionTemplates[0]!.inspirationIds = ['manual'];
    },
    path: ['questions', 'questionTemplates', 0, 'inspirationIds', 0],
  },
  {
    name: 'candidate report used to judge technical correctness',
    change: (d) => {
      d.rubric.criteria[0]!.referenceIds = ['topic'];
    },
    path: ['rubric', 'criteria', 0, 'referenceIds', 0],
  },
  {
    name: 'missing criterion reference in a sourced role',
    change: (d) => {
      delete d.rubric.criteria[0]!.referenceIds;
    },
    path: ['rubric', 'criteria', 0, 'referenceIds'],
  },
  {
    name: 'missing question provenance in a sourced role',
    change: (d) => {
      delete d.questions.questionTemplates[0]!.inspirationIds;
    },
    path: ['questions', 'questionTemplates', 0, 'inspirationIds'],
  },
  {
    name: 'references without a catalog',
    change: (d) => {
      delete d.role.sources;
    },
    path: ['questions', 'questionTemplates', 0, 'inspirationIds', 0],
  },
  {
    name: 'non-web source URL',
    change: (d) => {
      d.role.sources![0]!.url = 'file:///manual';
    },
    path: ['role', 'sources', 0, 'url'],
  },
];

it.each(invalidSources)('locates an invalid source: $name', ({ change, path }) => {
  const docs = sourcedExample();
  change(docs);
  const result = roleConfigSchema.safeParse(docs);
  expect(result.error?.issues.map((issue) => issue.path)).toContainEqual(path);
});

it('retains interview provenance and technical references for both published content drafts', async () => {
  for (const id of ['backend', 'ai_app']) {
    const role = await loadRoleConfig(id);
    expect(role.sources?.length).toBeGreaterThan(0);
    expect(role.questionTemplates.every((q) => q.inspirationIds?.length)).toBe(true);
    expect(role.criteria.every((criterion) => criterion.referenceIds?.length)).toBe(true);
  }
});

it.each(['backend', 'ai_app'])(
  'keeps every active %s skill assessable from a practice question',
  async (roleId) => {
    const role = await loadRoleConfig(roleId);
    const usedCriteria = new Set(
      role.questionTemplates
        .filter((question) => !question.deprecated)
        .flatMap((question) => question.criterionIds),
    );
    const assessedSkills = new Set(
      role.criteria
        .filter((criterion) => !criterion.deprecated && usedCriteria.has(criterion.criterionId))
        .map((criterion) => criterion.skillId),
    );
    const uncovered = role.skills
      .flatMap((area) => area.topics)
      .filter((topic) => !topic.deprecated && !assessedSkills.has(topic.skillId))
      .map((topic) => topic.skillId);
    expect(uncovered).toEqual([]);
  },
);

it('loads the shipped roles through the normal server entry point', async () => {
  const ids = await listRoleIds();
  expect(ids).toEqual(expect.arrayContaining(['backend', 'ai_app']));
  for (const id of ids) {
    const role = await loadRoleConfig(id);
    expect(role.roleId).toBe(id);
    expect(role.questionTemplates.length).toBeGreaterThan(0);
  }
});

const diskTest = it.extend('root', async ({ onTestFinished }) => {
  const root = await mkdtemp(join(tmpdir(), 'preploop-role-'));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const dir = join(root, 'sample');
  await mkdir(dir);
  const docs = example();
  await Promise.all(
    Object.entries(docs).map(([name, value]) => writeFile(join(dir, name + '.yaml'), dump(value))),
  );
  return root;
});

diskTest('shares cached reads without sharing mutable data between callers', async ({ root }) => {
  const read = createRoleConfigLoader(root);
  const [first, second] = await Promise.all([read('sample'), read('sample')]);
  first.questionTemplates[0]!.skillIds.length = 0;
  expect(second.questionTemplates[0]!.skillIds).toEqual(['sample.area.topic']);
  await writeFile(join(root, 'sample', 'role.yaml'), 'broken: [');
  expect(await read('sample')).toEqual(second);
  await expect(createRoleConfigLoader(root)('sample')).rejects.toThrow('sample/role.yaml');
});

diskTest(
  'reports a bad reference with its filename and field, and retries after correction',
  async ({ root }) => {
    const read = createRoleConfigLoader(root);
    const file = join(root, 'sample', 'questions.yaml');
    const original = example().questions;
    const changed = structuredClone(original);
    changed.questionTemplates[0]!.criterionIds[0] = 'sample.area.topic.missing';
    await writeFile(file, dump(changed));
    await expect(read('sample')).rejects.toThrow(
      'sample/questions.yaml.questionTemplates[0].criterionIds[0] — 找不到评价要点 sample.area.topic.missing',
    );
    await writeFile(file, dump(original));
    expect((await read('sample')).questionsVersion).toBe('2');
  },
);

diskTest('identifies invalid YAML, duplicate YAML keys and absent files', async ({ root }) => {
  const read = createRoleConfigLoader(root);
  const file = join(root, 'sample', 'rubric.yaml');
  await writeFile(file, 'rubricVersion: [');
  await expect(read('sample')).rejects.toThrow(/sample\/rubric\.yaml.*第 \d+ 行/);
  await writeFile(file, "rubricVersion: '1'\nrubricVersion: '2'\n");
  await expect(read('sample')).rejects.toThrow(/sample\/rubric\.yaml.*duplicated mapping key/);
  await rm(file);
  await expect(read('sample')).rejects.toThrow('rubric.yaml');
});

diskTest(
  'discovers additional roles and reports a missing launch role or an unexpected YAML file',
  async ({ root }) => {
    await mkdir(join(root, 'backend'));
    await expect(listRoleIds(root)).rejects.toThrow('缺少岗位目录 ai_app');
    await mkdir(join(root, 'ai_app'));
    expect(await listRoleIds(root)).toEqual(['ai_app', 'backend', 'sample']);
    await writeFile(join(root, 'sample', 'question.yaml'), '{}');
    await expect(createRoleConfigLoader(root)('sample')).rejects.toThrow('sample/question.yaml');
  },
);

diskTest('requires a valid directory name and a matching role ID', async ({ root }) => {
  const read = createRoleConfigLoader(root);
  await expect(read('Bad Role')).rejects.toThrow('岗位 ID');
  await rename(join(root, 'sample'), join(root, 'other'));
  await expect(read('other')).rejects.toThrow('other/role.yaml.roleId');
});
