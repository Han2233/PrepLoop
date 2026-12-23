import { matchPublicCards } from './interview-depth';
import { publicFamily } from './interview-library';
import { internetRole, targetSignal } from './internet-role';

const nonRequired =
  /无需|不用|不要求|非必需|不涉及|不负责|非主要|只需了解|建议了解|不接触|不维护|仅了解|加分项|加分条件|简历|优先考虑|nice to have|not required|optional|is a plus/iu;

export function warmupCard(goal: string, jd: string) {
  if (!jd || targetSignal(goal, jd) !== 'internet') return undefined;
  const heading =
    jd.match(
      /(?:目标岗位|应聘岗位|职位名称|岗位名称|招聘岗位|^岗位|^职位|job title)\s*[：:]\s*([^。；\n]+)/imu,
    )?.[1] ?? jd.split(/[：:。；;\n]/u, 1)[0]!;
  const explicitHeading = internetRole(heading) === 'internet' && heading.length <= 50;
  const role = explicitHeading ? heading : goal.split(/[：:。；;\n]/u, 1)[0]!;
  const required = jd
    .split(/[。；;\n]/u)
    .filter((clause) => !nonRequired.test(clause))
    .join(' ');
  const family = publicFamily(role, '');
  if (
    internetRole(role) !== 'internet' ||
    role.length > 65 ||
    !family ||
    (!explicitHeading && publicFamily('', required) !== family)
  )
    return undefined;
  const text = required.normalize('NFKC').toLowerCase().replace(/\s+/gu, '');
  return matchPublicCards(role, required).find((card) => {
    const matched = card.terms.filter((term) =>
      text.includes(term.normalize('NFKC').toLowerCase().replace(/\s+/gu, '')),
    );
    return (
      matched.length >= 2 ||
      matched.some((term) => (/\p{Script=Han}/u.test(term) ? term.length >= 3 : term.length >= 5))
    );
  });
}
