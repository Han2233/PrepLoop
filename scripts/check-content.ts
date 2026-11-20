import { listRoleIds, loadRoleConfig } from '../src/server/content/load-role-config';

async function main() {
  const ids = await listRoleIds();
  for (const id of ids) {
    try {
      const role = await loadRoleConfig(id);
      const skills = role.skills.reduce((count, area) => count + area.topics.length, 0);
      console.info(
        `${role.name} (${id}) · 配置 ${role.version} · 题目 ${role.questionsVersion} · 评价规则 ${role.rubricVersion} · ${skills} 项技能 / ${role.questionTemplates.length} 道参考题 / ${role.criteria.length} 个评价要点`,
      );
    } catch (error) {
      console.error(error instanceof Error ? error.message : '无法读取岗位 ' + id);
      process.exitCode = 1;
    }
  }
  if (!process.exitCode) console.info(`通过校验，共 ${ids.length} 个岗位。`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : '无法读取岗位目录');
  process.exitCode = 1;
});
