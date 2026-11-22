import { useId, type ReactNode } from 'react';
import type { Lesson } from '@/lib/lesson';

type Chart = Extract<NonNullable<Lesson['steps'][number]['diagram']>, { kind: 'chart' }>;
const colors = [
  'text-primary',
  'text-status-demonstrated',
  'text-issue-knowledge',
  'text-foreground',
];
const dashes = [undefined, '7 4', '2 3', '8 3 2 3'];

function LineMarker({ series, x, y }: { series: number; x: number; y: number }) {
  if (series === 0) return <circle cx={x} cy={y} r={3.8} />;
  if (series === 1) return <rect x={x - 3.4} y={y - 3.4} width={6.8} height={6.8} />;
  if (series === 2) return <path d={`M${x} ${y - 5}l4.5 5-4.5 5-4.5-5Z`} />;
  return <path d={`M${x} ${y - 5}l4.6 8h-9.2Z`} />;
}

function labelLines(label: string, slotWidth: number) {
  const lines: string[] = [];
  let line = '',
    width = 0;
  for (const char of label) {
    const advance = /[ -~]/.test(char) ? 7.5 : 14;
    if (line && width + advance > slotWidth - 8) {
      lines.push(line);
      line = '';
      width = 0;
    }
    line += char;
    width += advance;
  }
  if (line) lines.push(line);
  return lines;
}

function chartScale(chart: Chart) {
  const values = chart.series.flatMap((series) => series.values);
  let min = Math.min(...values),
    max = Math.max(...values);
  if (chart.chartType === 'bar' || min === max) {
    min = Math.min(min, 0);
    max = Math.max(max, 0);
  }
  if (min === max) max = 1;
  // Normalize before choosing ticks so tiny finite readings can still share a readable axis.
  const magnitude = Math.max(Number.MIN_VALUE, 10 ** Math.floor(Math.log10(Math.max(-min, max))));
  const low = min / magnitude,
    high = max / magnitude;
  const roughStep = (high - low) / 4;
  const power = 10 ** Math.floor(Math.log10(roughStep || 1));
  const stride = ([1, 2, 5, 10].find((n) => n * power >= roughStep) ?? 10) * power;
  const start = Math.floor(low / stride),
    end = Math.ceil(high / stride);
  const ticks = Array.from({ length: end - start + 1 }, (_, i) => (start + i) * stride);
  const fraction = (value: number) => (value - start * stride) / ((end - start) * stride || 1);
  return { magnitude, ticks, fraction };
}

function formatTick(value: number) {
  return Number(value.toPrecision(12)).toString();
}

export function LessonChart({ diagram, dataTable }: { diagram: Chart; dataTable?: ReactNode }) {
  const id = useId();
  const isBar = diagram.chartType === 'bar';
  const { ticks, magnitude, fraction } = chartScale(diagram);
  const displayedTicks = ticks.map((tick) => formatTick(tick * magnitude));
  // Preserve distinguishable labels even for tightly clustered measurements.
  if (new Set(displayedTicks).size !== ticks.length) {
    ticks.forEach((tick, i) => {
      displayedTicks[i] = String(tick * magnitude);
    });
  }
  const left = Math.max(36, ...displayedTicks.map((v) => v.length * 8 + 12));
  // Short numeric ticks can share a phone-width line plot without hiding its final point.
  const compactTicks = !isBar && diagram.categories.every((label) => /^\d{1,2}$/.test(label));
  const slot = compactTicks ? 24 : Math.max(64, diagram.series.length * 12 + 20);
  const width = Math.max(250, left + diagram.categories.length * slot + 12);
  const plotWidth = width - left - 12;
  const slotWidth = plotWidth / diagram.categories.length;
  const labelRows = diagram.categories.map((c) => labelLines(c, slotWidth));
  const top = 12,
    bottom = 184;
  const height = bottom + 12 + Math.max(...labelRows.map((rows) => rows.length)) * 17;
  const x = (position: number) => (position / width) * 100 + '%';
  const center = (i: number) => left + (i + 0.5) * slotWidth;
  const y = (scaled: number) => bottom - fraction(scaled) * (bottom - top);
  const baseline = y(0);
  const groupWidth = Math.min(slotWidth * 0.74, 20 * diagram.series.length);
  const barWidth = groupWidth / diagram.series.length;
  const paint = (index: number) =>
    index ? 'url(#' + id + '-pattern-' + index + ')' : 'currentColor';

  return (
    <div className="grid min-w-0 gap-3 p-3 sm:p-4">
      <ul aria-label="数据系列" className="text-meta flex flex-wrap gap-x-4 gap-y-1">
        {diagram.series.map((series, index) => (
          <li key={series.name} className="inline-flex min-w-0 items-center gap-1.5">
            <svg
              aria-hidden="true"
              viewBox="0 0 26 16"
              width="26"
              height="16"
              className={colors[index] + ' shrink-0'}
              fill="currentColor"
            >
              {isBar ? (
                <rect
                  x="3"
                  y="2"
                  width="20"
                  height="12"
                  rx="1"
                  fill={paint(index)}
                  stroke="currentColor"
                />
              ) : (
                <>
                  <path
                    d="M1 8H25"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeDasharray={dashes[index]}
                  />
                  <LineMarker series={index} x={13} y={8} />
                </>
              )}
            </svg>
            <span className="wrap-anywhere">{series.name}</span>
          </li>
        ))}
      </ul>
      <p className="text-meta text-muted-foreground wrap-anywhere">
        {diagram.yLabel}（{diagram.unit}）
      </p>
      <div className="min-w-0 overflow-x-auto" tabIndex={0} role="region" aria-label="图表绘图区">
        <svg
          role="img"
          aria-labelledby={id + '-title'}
          height={height}
          className="block w-full"
          style={{ minWidth: width }}
        >
          <title id={id + '-title'}>
            {diagram.xLabel + '与' + diagram.yLabel + '（' + diagram.unit + '）'}
          </title>
          {!isBar && (
            <defs>
              {diagram.series.map((series, index) => (
                <g key={series.name} id={id + '-point-' + index}>
                  <LineMarker series={index} x={0} y={0} />
                </g>
              ))}
            </defs>
          )}
          {isBar && (
            <defs>
              {diagram.series.slice(1).map((series, i) => (
                <pattern
                  key={series.name}
                  id={id + '-pattern-' + (i + 1)}
                  width="6"
                  height="6"
                  patternUnits="userSpaceOnUse"
                  className={colors[i + 1]}
                >
                  <rect width="6" height="6" fill="currentColor" opacity=".14" />
                  {i === 1 ? (
                    <circle cx="3" cy="3" r="1.3" fill="currentColor" />
                  ) : (
                    <path
                      d={i === 0 ? 'M-1 1L1-1M0 6L6 0M5 7L7 5' : 'M0 3H6M3 0V6'}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.2"
                    />
                  )}
                </pattern>
              ))}
            </defs>
          )}
          {ticks.map((tick, i) => (
            <g key={i}>
              <line
                x1={x(left)}
                x2={x(left + plotWidth)}
                y1={y(tick)}
                y2={y(tick)}
                stroke={tick === 0 ? 'var(--muted-foreground)' : 'var(--border)'}
              />
              <text
                x={x(left - 7)}
                y={y(tick)}
                textAnchor="end"
                dominantBaseline="middle"
                fontSize="12"
                fill="currentColor"
                className="text-muted-foreground"
              >
                {displayedTicks[i]}
              </text>
            </g>
          ))}
          {diagram.series.map((series, index) => (
            <g key={series.name} className={colors[index]} fill="currentColor">
              {!isBar && (
                <svg
                  aria-hidden="true"
                  width="100%"
                  height={height}
                  viewBox={'0 0 ' + width + ' ' + height}
                  preserveAspectRatio="none"
                >
                  <polyline
                    points={series.values
                      .map((v, i) => center(i) + ',' + y(v / magnitude))
                      .join(' ')}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.3"
                    vectorEffect="non-scaling-stroke"
                    strokeDasharray={dashes[index]}
                  />
                </svg>
              )}
              {series.values.map((value, i) => {
                const pointY = y(value / magnitude);
                const barLeft = center(i) - groupWidth / 2 + index * barWidth + 1;
                return (
                  <g key={i}>
                    <title>
                      {diagram.categories[i] +
                        ' · ' +
                        series.name +
                        '：' +
                        String(value) +
                        ' ' +
                        diagram.unit}
                    </title>
                    {isBar ? (
                      <rect
                        x={x(barLeft)}
                        y={Math.min(baseline, pointY)}
                        width={x(barWidth - 2)}
                        height={Math.abs(baseline - pointY)}
                        fill={paint(index)}
                        stroke="currentColor"
                      />
                    ) : (
                      <use href={'#' + id + '-point-' + index} x={x(center(i))} y={pointY} />
                    )}
                    {isBar && value === 0 && (
                      <line
                        x1={x(barLeft)}
                        x2={x(barLeft + barWidth - 2)}
                        y1={baseline}
                        y2={baseline}
                        stroke="currentColor"
                        strokeWidth="2.4"
                      />
                    )}
                  </g>
                );
              })}
            </g>
          ))}
          {labelRows.map((rows, i) => (
            <text
              key={i}
              textAnchor="middle"
              fontSize="13"
              fill="currentColor"
              className="text-muted-foreground"
            >
              {rows.map((row, j) => (
                <tspan key={j} x={x(center(i))} y={bottom + 20 + j * 17}>
                  {row}
                </tspan>
              ))}
            </text>
          ))}
        </svg>
      </div>
      <p className="text-meta text-muted-foreground -mt-2 text-center wrap-anywhere">
        {diagram.xLabel}
      </p>
      <details className="text-meta">
        <summary className="text-primary-soft-foreground w-fit cursor-pointer py-1 font-medium">
          查看图表数据
        </summary>
        <div className="mt-1 max-w-full overflow-x-auto">
          {dataTable ?? (
            <table className="w-full border-collapse text-left tabular-nums">
              <caption className="sr-only">
                {diagram.yLabel}（{diagram.unit}）
              </caption>
              <thead>
                <tr>
                  <th scope="col" className="border-border border-b p-2">
                    {diagram.xLabel}
                  </th>
                  {diagram.series.map((series) => (
                    <th
                      key={series.name}
                      scope="col"
                      className="border-border border-b p-2 text-right"
                    >
                      {series.name}（{diagram.unit}）
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {diagram.categories.map((c, i) => (
                  <tr key={c}>
                    <th scope="row" className="border-border-subtle border-b p-2 font-medium">
                      {c}
                    </th>
                    {diagram.series.map((series) => (
                      <td
                        key={series.name}
                        className="border-border-subtle border-b p-2 text-right"
                      >
                        {String(series.values[i])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </details>
    </div>
  );
}
