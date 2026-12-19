export function projectCaption(title: string) {
  return title.length <= 22 && !/[\n。！？；，,]/.test(title) ? title : undefined;
}

// Older offline plans used a slice of the learner's goal as both the role and title.
// Keep that prose in the goal disclosure, never repeat it in the page heading.
export function projectHeading(title: string, role: string | null, roles: readonly string[]) {
  if (projectCaption(title)) return title;
  if (role && projectCaption(role))
    return role.endsWith('面试') ? role + '准备' : role + '面试准备';
  const matches = roles.filter((name) => (role || title).includes(name));
  return matches.length === 1 ? matches[0] + '面试准备' : '面试准备';
}
