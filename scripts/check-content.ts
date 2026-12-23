import { publicCards } from '../src/server/domain/public-bank';
import { listCardRoleIds, loadKnowledgeCards } from '../src/server/content/load-knowledge-cards';
import { listRoleIds, loadRoleConfig } from '../src/server/content/load-role-config';

async function main() {
  const ids = await listRoleIds();
  console.info(
    `公共面试考点 ${publicCards.length} 项，${new Set(publicCards.map((card) => card.family)).size} 类岗位，${publicCards.filter((card) => card.task).length} 项带现场练习。`,
  );
  for (const cardRoleId of await listCardRoleIds()) {
    if (!ids.includes(cardRoleId)) throw new Error('知识卡片目录缺少对应的岗位配置 ' + cardRoleId);
  }
  for (const id of ids) {
    try {
      const role = await loadRoleConfig(id);
      const cards = await loadKnowledgeCards(role);
      const passages = cards.reduce((count, card) => count + card.passages.length, 0);
      const skills = role.skills.reduce((count, area) => count + area.topics.length, 0);
      console.info(
        `${role.name} (${id}) · 配置 ${role.version} · 题目 ${role.questionsVersion} · 评价规则 ${role.rubricVersion} · ${skills} 项技能 / ${role.questionTemplates.length} 道参考题 / ${role.criteria.length} 个评价要点`,
      );
      console.info(`  ${cards.length} 张正式知识卡片 / ${passages} 个段落`);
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
