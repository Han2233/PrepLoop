import { join } from 'node:path';
import { listFiles, readJson } from './files';
import {
  annotationSchema,
  idSchema,
  splitSchema,
  caseIndexSchema,
  evalCaseSchema,
  hiddenFactSheetSchema,
  splitPlanSchema,
  type Annotation,
  type Assignment,
  type EvalCase,
  type HiddenFactSheet,
  type Split,
  type SplitPlan,
} from './schemas/case';
import { reviewSmokeSamples } from './schemas/review-smoke';
import { checkAssignments, checkFormalTextPlan } from './split';

export interface Dataset {
  cases: Map<string, { data: EvalCase; split: Split }>;
  annotations: { path: string; data: Annotation }[];
  facts: Map<string, HiddenFactSheet>;
  plan?: SplitPlan;
}

export async function readCaseFile(filename: string, caseId: string) {
  const data = await readJson(filename, evalCaseSchema);
  if (data.caseId !== caseId) throw new Error(filename + ' — 文件名与案例 ID 不一致');
  return data;
}

export async function readCases(root: string, split: Split, caseId?: string) {
  const dir = join(root, 'cases', splitSchema.parse(split));
  const names =
    caseId !== undefined
      ? [idSchema.parse(caseId) + '.json']
      : (await listFiles(dir)).filter((name) => name.endsWith('.json'));
  if (!names.length) throw new Error('所选集合没有案例 ' + split);
  return Promise.all(
    names.map((name) => {
      const id = idSchema.parse(name.slice(0, -5));
      return readCaseFile(join(dir, name), id);
    }),
  );
}

export function checkAnnotationEvidence(
  path: string,
  annotation: Annotation,
  example: Pick<EvalCase, 'input'>,
) {
  const { answer, context } = example.input;
  const utterances = new Map(
    context.filter((u) => u.speakerRole === 'candidate').map((u) => [u.utteranceId, u.text]),
  );
  utterances.set('answer', answer);
  for (const point of annotation.points) {
    for (const span of point.evidence) {
      const text = utterances.get(span.utteranceId);
      if (
        text === undefined ||
        span.charEnd > text.length ||
        text.slice(span.charStart, span.charEnd) !== span.quote
      ) {
        throw new Error(
          path + ' — 无法在候选人原话中定位 ' + point.pointId + ' / ' + span.utteranceId,
        );
      }
    }
  }
}

export async function loadDataset(root: string, scratch = false): Promise<Dataset> {
  const dataset: Dataset = { cases: new Map(), annotations: [], facts: new Map() };
  for (const path of await listFiles(root)) {
    if (!scratch && path.startsWith('scratch/')) continue;
    if (!path.endsWith('.json')) {
      if (/\.(?:json|jsonl|json5)$/i.test(path))
        throw new Error('评测数据需要使用 .json 文件 ' + path);
      continue;
    }
    const filename = join(root, path);
    const item = /^cases\/(dev|test)\/([^/]+)\.json$/.exec(path);
    const raw = /^annotations\/raw\/([^/]+)\/([^/]+)\.json$/.exec(path);
    const final = /^annotations\/final\/([^/]+)\.json$/.exec(path);
    const fact = /^hidden-facts\/([^/]+)\.json$/.exec(path);
    if (item) {
      const data = await readCaseFile(filename, item[2]!);
      if (dataset.cases.has(data.caseId)) throw new Error(path + ' — 重复的案例 ID ' + data.caseId);
      dataset.cases.set(data.caseId, { data, split: item[1] === 'dev' ? 'dev' : 'test' });
    } else if (raw || final) {
      const data = await readJson(filename, annotationSchema);
      if (data.caseId !== (raw ? raw[2] : final![1]) || (raw && raw[1] !== data.annotatorId)) {
        throw new Error(path + ' — 标注路径与案例或标注者 ID 不一致');
      }
      dataset.annotations.push({ path, data });
    } else if (fact) {
      const data = await readJson(filename, hiddenFactSheetSchema);
      if (data.scenarioId !== fact[1])
        throw new Error(path + ' — 隐藏事实单文件名与场景 ID 不一致');
      dataset.facts.set(data.scenarioId, data);
    } else if (path === 'splits.json') {
      dataset.plan = await readJson(filename, splitPlanSchema);
    } else if (scratch && path === 'review-calibration.json') {
      await readJson(filename, reviewSmokeSamples);
    } else if (scratch && path === 'split-index.json') {
      await readJson(filename, caseIndexSchema);
    } else {
      throw new Error('评测 JSON 放在未识别的位置 ' + path);
    }
  }

  const placed: Assignment[] = [];
  for (const { data, split } of dataset.cases.values()) {
    placed.push({
      caseId: data.caseId,
      roleId: data.roleId,
      questionFamily: data.questionFamily,
      projectScenario: data.projectScenario,
      split,
    });
  }
  checkAssignments(placed);
  if (dataset.plan) {
    if (scratch) checkAssignments(dataset.plan.assignments, dataset.plan);
    else checkFormalTextPlan(dataset.plan);
    if (dataset.plan.assignments.length !== placed.length)
      throw new Error('splits.json 的案例清单与磁盘不一致');
    for (const row of dataset.plan.assignments) {
      const entry = dataset.cases.get(row.caseId);
      if (
        !entry ||
        entry.split !== row.split ||
        entry.data.roleId !== row.roleId ||
        entry.data.questionFamily !== row.questionFamily ||
        entry.data.projectScenario !== row.projectScenario
      ) {
        throw new Error('splits.json 与案例不一致 ' + row.caseId);
      }
    }
  }
  for (const { path, data } of dataset.annotations) {
    const entry = dataset.cases.get(data.caseId);
    if (!entry) throw new Error(path + ' — 标注找不到对应案例 ' + data.caseId);
    checkAnnotationEvidence(path, data, entry.data);
  }
  for (const fact of dataset.facts.values()) {
    if (!dataset.cases.has(fact.caseId))
      throw new Error('隐藏事实单 ' + fact.scenarioId + ' 找不到案例 ' + fact.caseId);
  }
  return dataset;
}
