const projectPlanPrefix = 'plan-';

/** Open-role projects version their role config, questions and rubric by the project's own plan. */
export function projectPlanVersion(projectId: string) {
  return projectPlanPrefix + projectId;
}

const labels = {
  rubric: ['评价规则', '项目专属评价要点'],
  questions: ['题目版本', '项目专属题目'],
  role: ['岗位配置', '项目专属准备路线'],
} as const;

/** User-facing name of a recorded version; project plan versions never show their internal ID. */
export function versionLabel(kind: keyof typeof labels, version: string) {
  const [named, plan] = labels[kind];
  return version.startsWith(projectPlanPrefix) ? plan : named + ' ' + version;
}
