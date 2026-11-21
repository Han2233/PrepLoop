import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { checkFrozen, loadSettings, verifyFreeze } from './settings';

it('reads a tagged fixture with the pinned code and rejects changed cards, code or freeze contents', async ({
  onTestFinished,
}) => {
  const runtime = await loadSettings(process.cwd());
  const root = mkdtempSync(join(tmpdir(), 'preploop-freeze-fixture-'));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  git('init', '-q');
  git('config', 'user.email', 'fixture@example.test');
  git('config', 'user.name', 'Fixture');
  writeFileSync(join(root, 'fixture.txt'), 'code');
  git('add', '.');
  git('commit', '-qm', 'fixture code');
  const config = {
    ...runtime.settings,
    gitCommit: git('rev-parse', 'HEAD'),
    experimentId: 'fixture',
    modelRelease: 'fixture',
    systemFingerprint: 'fake-v1',
    subsets: { learningCaseIds: [], secondReviewerCaseIds: [], followUpScenarioIds: [] },
  };
  mkdirSync(join(root, 'eval/frozen'), { recursive: true });
  const file = join(root, 'eval/frozen/fixture.json');
  writeFileSync(file, JSON.stringify(config));
  git('add', '.');
  git('commit', '-qm', 'freeze fixture');
  git('tag', 'freeze/fixture');
  const match = await verifyFreeze(root, 'fixture', runtime);
  expect(() => checkFrozen(match.config, match.settings)).not.toThrow();
  expect(() =>
    checkFrozen(match.config, { ...match.settings, knowledgeCardsHash: 'f'.repeat(64) }),
  ).toThrow('knowledgeCardsHash');
  writeFileSync(join(root, 'fixture.txt'), 'changed');
  await expect(verifyFreeze(root, 'fixture', runtime)).rejects.toThrow('冻结提交');
  git('restore', 'fixture.txt');
  writeFileSync(file, JSON.stringify({ ...config, modelAlias: 'changed' }));
  await expect(verifyFreeze(root, 'fixture', runtime)).rejects.toThrow('Git 标签');
});
