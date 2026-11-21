import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { compile } from 'tailwindcss';
import { Button } from '../../src/components/ui/button';
import { Card } from '../../src/components/ui/card';
import { IssueTypeBadge } from '../../src/components/review/issue-type-badge';
import type { Annotation, Split } from '../schemas/case';
import { differenceLabels, type AgreementReport } from './agreement';
import type { Pool } from './workbook';

type PointRow = AgreementReport['cases'][number]['points'][number];
type ReportView = { report: AgreementReport; pool: Pool; split: Split; demo?: boolean };

function Judgment({ id, point }: { id: string; point: Annotation['points'][number] | null }) {
  return (
    <div className="min-w-0 space-y-1">
      <p className="text-meta text-muted-foreground">{id}</p>
      {point ? (
        <>
          <p className="text-title font-semibold">{point.judgeable ? '可以判断' : '信息不足'}</p>
          <p>{point.expectedPoint}</p>
          {point.criterionId && <p className="text-meta">评价规则 · {point.criterionId}</p>}
          {point.isProblem !== undefined && <p>{point.isProblem ? '应检问题' : '参考要点'}</p>}
          {point.issueType && <IssueTypeBadge type={point.issueType} />}
          {point.evidence.map((span, i) => (
            <div key={i}>
              <q className="bg-highlight text-foreground">{span.quote}</q>
              <span className="text-caption text-muted-foreground">
                {' '}
                {span.utteranceId} [{span.charStart}, {span.charEnd})
              </span>
            </div>
          ))}
          {!point.evidence.length && <p className="text-meta text-muted-foreground">未附原话</p>}
        </>
      ) : (
        <p>未列出此要点</p>
      )}
    </div>
  );
}

function PointComparison({ row, report }: { row: PointRow; report: AgreementReport }) {
  return (
    <article className="border-border space-y-2 border-t py-3">
      <p className="font-semibold">
        {row.pointId}{' '}
        <span className="text-meta text-muted-foreground font-normal">
          {row.differences.map((reason) => differenceLabels[reason]).join('、') || '两份标注一致'}
        </span>
      </p>
      {row.needsAlignment && <p>同名要点的含义或规则对应待核对，本项单列复核。</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Judgment id={report.leftId} point={row.left} />
        <Judgment id={report.rightId} point={row.right} />
      </div>
    </article>
  );
}

function ReportPage({ report, pool, split, demo }: ReportView) {
  const metrics = [
    ['双方已提交的案例', report.pairedCases + ' / ' + report.cases.length],
    [
      '逐要点一致率',
      report.agreement === null
        ? '不可计算'
        : (100 * report.agreement).toLocaleString('zh-CN', { maximumFractionDigits: 1 }) + '%',
    ],
    ['Cohen’s κ', report.kappa === null ? '不可计算' : report.kappa.toFixed(3)],
    ['待复核要点', String(report.differences)],
  ];
  return (
    <main className="text-body mx-auto max-w-5xl space-y-5 px-4 py-6 wrap-anywhere sm:px-6">
      <header className="space-y-1">
        <p className="text-meta text-muted-foreground">
          PrepLoop 面试练习室 · {pool === 'scratch' ? '调试样例' : '人工标注'} ·{' '}
          {split === 'dev' ? '开发集' : '测试集'}
        </p>
        <h1 className="text-heading font-semibold">标注一致性报告</h1>
        <p>
          {report.leftId} 与 {report.rightId} 的独立标注
        </p>
      </header>
      <section aria-label="一致性统计" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {metrics.map(([label, value]) => (
          <Card key={label} className="p-4">
            <p className="text-meta text-muted-foreground">{label}</p>
            <p className="text-heading mt-1 font-semibold tabular-nums">{value}</p>
          </Card>
        ))}
      </section>
      <p>
        共同可比 {report.compared} 项，其中 {report.agreed} 项对“能否判断”意见一致。单方列出{' '}
        {report.oneSided} 项，要点对应待确认 {report.unaligned} 项，均单列复核。
      </p>
      {report.kappa === null && (
        <p className="text-muted-foreground">
          {report.compared
            ? '双方的判断都落在同一类别，κ 的分母为零。'
            : '尚无双方均已判断的可比要点。'}
        </p>
      )}
      {report.cases.map((row) => {
        const disputed = row.points.filter((p) => p.differences.length);
        const shared = row.points.filter((p) => !p.differences.length);
        return (
          <Card key={row.caseId} className="space-y-3">
            <header>
              <p className="text-meta text-muted-foreground">{row.caseId}</p>
              <h2 className="text-title font-semibold">{row.question}</h2>
            </header>
            <blockquote className="border-primary-soft-foreground text-foreground border-l-2 pl-3 whitespace-pre-wrap">
              {row.answer}
            </blockquote>
            {row.context.length > 0 && (
              <details>
                <summary className="text-primary-soft-foreground cursor-pointer">
                  查看对话上下文（{row.context.length} 段）
                </summary>
                <ul className="mt-2 space-y-2">
                  {row.context.map((u) => (
                    <li key={u.utteranceId}>
                      <p className="text-meta text-muted-foreground">
                        {
                          { candidate: '候选人', interviewer: '面试官', unknown: '身份待确认' }[
                            u.speakerRole
                          ]
                        }{' '}
                        · {u.utteranceId}
                      </p>
                      <p className="whitespace-pre-wrap">{u.text}</p>
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {row.missing.length ? (
              <p>等待 {row.missing.join('、')} 提交，案例尚未参与统计。</p>
            ) : (
              <>
                <h3 className="text-title font-semibold">
                  {disputed.length ? '待复核要点' : '双方已完成对照'}
                </h3>
                {disputed.map((p) => (
                  <PointComparison key={p.pointId} row={p} report={report} />
                ))}
                {!row.points.length && <p>双方均已确认本例无要点。</p>}
                {shared.length > 0 && (
                  <details>
                    <summary className="text-primary-soft-foreground cursor-pointer font-medium">
                      查看一致的 {shared.length} 个要点
                    </summary>
                    {shared.map((p) => (
                      <PointComparison key={p.pointId} row={p} report={report} />
                    ))}
                  </details>
                )}
              </>
            )}
          </Card>
        );
      })}
      {demo && (
        <section className="flex flex-wrap gap-2" aria-label="下载空白模板">
          {[report.leftId, report.rightId].map((id) => (
            <Button key={id} asChild variant="secondary">
              <a href={'/templates/' + id + '.json'} download>
                下载 {id} 空白模板
              </a>
            </Button>
          ))}
        </section>
      )}
    </main>
  );
}

/** Compile only the utility classes in the report so the saved HTML also works offline. */
export async function renderReport(view: ReportView) {
  const markup = renderToStaticMarkup(<ReportPage {...view} />);
  const path = fileURLToPath(new URL('../../src/app/globals.css', import.meta.url));
  const stylesheet = await compile(await readFile(path, 'utf8'), {
    base: dirname(path),
    async loadStylesheet(id, base) {
      const file = createRequire(join(base, 'report.cjs')).resolve(
        id === 'tailwindcss' ? 'tailwindcss/index.css' : id,
      );
      return { path: file, base: dirname(file), content: await readFile(file, 'utf8') };
    },
  });
  const classes = [...markup.matchAll(/ class="([^"]+)"/g)].flatMap((m) =>
    m[1]!.replaceAll('&amp;', '&').split(' '),
  );
  const css = stylesheet.build([...new Set(classes)]);
  return (
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>标注一致性报告 · PrepLoop</title><style>' +
    css +
    '</style></head><body>' +
    markup +
    '</body></html>'
  );
}
