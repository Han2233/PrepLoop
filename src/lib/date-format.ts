const parts = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Hong_Kong',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function fields(date: Date) {
  const p = Object.fromEntries(parts.formatToParts(date).map(({ type, value }) => [type, value]));
  return { year: p.year!, month: p.month!, day: p.day!, time: p.hour + ':' + p.minute };
}

/** Dates read as「11 月 23 日」(frontend.md §7); the year appears only outside the current year. */
export function formatDate(date: Date, now = new Date()) {
  const d = fields(date);
  const day = d.month + ' 月 ' + d.day + ' 日';
  return d.year === fields(now).year ? day : d.year + ' 年 ' + day;
}

export function formatDateTime(date: Date, now = new Date()) {
  return formatDate(date, now) + ' ' + fields(date).time;
}
