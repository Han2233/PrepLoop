function dutyKey(title: string) {
  return title.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();
}

export function dutyProgress(
  core: readonly string[],
  tasks: readonly { duty: string; independent: boolean; verified: boolean }[],
) {
  const titles = new Map<string, string>();
  for (const name of core) {
    const key = dutyKey(name);
    if (!titles.has(key)) titles.set(key, name.trim());
  }
  return Array.from(titles, ([key, title]) => {
    const relevant = tasks.filter(({ duty }) => dutyKey(duty) === key);
    const status = relevant.some((task) => task.independent && task.verified)
      ? ('confirmed' as const)
      : relevant.some((task) => task.independent)
        ? ('needs_evidence' as const)
        : relevant.length
          ? ('unpracticed' as const)
          : ('missing' as const);
    return { title, status };
  });
}
