import { loadEnvConfig } from '@next/env';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { reviewSmokeSamples, type ReviewSmokeSample } from '../../eval/schemas/review-smoke';
import { reviewPromptRefs } from '../../src/server/agents/reviewer';
import { generationParams } from '../../src/server/ai/config';
import type { CallRecord } from '../../src/server/ai/types';
import { loadKnowledgeCards } from '../../src/server/content/load-knowledge-cards';
import { loadRoleConfig } from '../../src/server/content/load-role-config';
import { getEnv, hasStandaloneDeepSeekKey } from '../../src/server/env';
import { runReview, type ReviewInput } from '../../src/server/pipelines/review';
import { projectCurriculum } from '../../src/server/services/project-role';

async function runSample(sample: ReviewSmokeSample, dir: string) {
  const calls: CallRecord[] = [];
  const file = join(dir, sample.id + '.json');
  try {
    const role = sample.bank
      ? await loadRoleConfig(sample.bank)
      : projectCurriculum(
          {
            title: sample.role,
            roleName: sample.role,
            summary: '合成面试试用',
            bank: null,
            resumeExcerpt: null,
            jdExcerpt: null,
            areas: [
              {
                title: sample.topic,
                topics: [
                  {
                    title: sample.topic,
                    catalogSkill: null,
                    exercise: sample.question,
                    criteria: [sample.criterion],
                  },
                ],
              },
            ],
          },
          null,
          sample.id,
        ).role;
    const revisionId = 'scratch';
    const utterances: ReviewInput['utterances'] = [];
    if (sample.prior) {
      utterances.push(
        { revisionId, utteranceId: 'prior0', speakerRole: 'interviewer', text: sample.prior[0] },
        { revisionId, utteranceId: 'prior1', speakerRole: 'candidate', text: sample.prior[1] },
      );
    }
    utterances.push(
      { revisionId, utteranceId: 'q', speakerRole: 'interviewer', text: sample.question },
      { revisionId, utteranceId: 'a', speakerRole: 'candidate', text: sample.answer },
    );
    const result = await runReview(
      {
        revisionId,
        qaItemId: sample.id,
        roleId: role.roleId,
        roleConfigVersion: role.version,
        rubricVersion: role.rubricVersion,
        resume: null,
        jobDescription: null,
        skillIds: [sample.bank ? sample.topic : role.criteria[0]!.skillId],
        questionUtteranceIds: ['q'],
        answerUtteranceIds: ['a'],
        utterances,
        followUpIndex: sample.prior ? 1 : 0,
      },
      role,
      await loadKnowledgeCards(role),
      {
        evalRunId: 'scratch-review',
        recordCall: (row) => {
          calls.push(row);
        },
      },
    );
    await writeFile(file, JSON.stringify({ id: sample.id, result, calls }, null, 2));
    console.info(
      sample.id,
      result.findings.map((f) => f.issueType ?? 'positive'),
    );
  } catch (error) {
    await writeFile(file, JSON.stringify({ id: sample.id, error: String(error), calls }, null, 2));
    console.error(sample.id, 'failed');
    process.exitCode = 1;
  }
}

async function main() {
  loadEnvConfig(process.cwd());
  const env = getEnv();
  if (!hasStandaloneDeepSeekKey(env))
    throw new Error('Set AI_PROVIDER=deepseek and supply DEEPSEEK_API_KEY to this process.');
  const path = 'eval/data/scratch/review-calibration.json';
  const samples = reviewSmokeSamples.parse(JSON.parse(await readFile(path, 'utf8')));
  const ids = new Set(process.argv.slice(2));
  const batch = samples.filter((s) => !ids.size || ids.has(s.id));
  if (!batch.length || (ids.size && batch.length !== ids.size))
    throw new Error('Unknown scratch sample ID.');
  const base = join('.data', 'review-smoke');
  await mkdir(base, { recursive: true });
  const dir = await mkdtemp(join(base, 'run-'));
  await writeFile(
    join(dir, 'manifest.json'),
    JSON.stringify(
      {
        source: path,
        inputHash: createHash('sha256').update(JSON.stringify(batch)).digest('hex'),
        ids: batch.map((s) => s.id),
        startedAt: new Date(),
        model: env.DEEPSEEK_MODEL,
        params: generationParams('review.generate', 'json_object'),
        promptRefs: reviewPromptRefs,
      },
      null,
      2,
    ),
  );
  console.info(dir);
  for (let i = 0; i < batch.length; i += 4)
    await Promise.all(batch.slice(i, i + 4).map((sample) => runSample(sample, dir)));
}
main().catch((error: unknown) => {
  console.error(String(error));
  process.exitCode = 1;
});
