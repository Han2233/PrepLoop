import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readReport } from './agreement';
import { renderReport } from './report';
import { createSheet, importSheet, jsonFile, readCases, readRaw } from './workbook';

export async function createDemoAssets(scratchRoot: string) {
  const cases = await readCases(scratchRoot, 'dev', 'scratch-handoff-01');
  const work = await mkdtemp(join(tmpdir(), 'preploop-annotation-demo-'));
  const assets = new Map<string, string>();
  try {
    for (const annotator of ['demo-a', 'demo-b']) {
      const blank = createSheet('scratch', 'dev', annotator, cases);
      assets.set('/templates/' + annotator + '.json', jsonFile(blank));
      const fixture = await readRaw(scratchRoot, annotator, cases[0]!);
      if (!fixture) throw new Error('缺少调试标注 ' + annotator);
      const filled = {
        ...blank,
        cases: blank.cases.map((row) => ({ ...row, points: fixture.points })),
      };
      await importSheet(work, blank, filled);
    }
    const report = await readReport(work, 'demo-a', 'demo-b', cases);
    assets.set('/', await renderReport({ report, pool: 'scratch', split: 'dev', demo: true }));
    assets.set('/report.json', jsonFile({ pool: 'scratch', split: 'dev', ...report }));
    return assets;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

export async function serveDemo(root: string, port: number) {
  const assets = await createDemoAssets(root);
  const server = createServer((req, res) => {
    const route = req.url?.split('?')[0] ?? '';
    const body = assets.get(route);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
    );
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    if (body === undefined) {
      res.writeHead(404).end();
      return;
    }
    if (route.startsWith('/templates/'))
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="' + route.slice('/templates/'.length) + '"',
      );
    res.writeHead(200, {
      'Content-Type': (route === '/' ? 'text/html' : 'application/json') + '; charset=utf-8',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  });
  server.once('error', (error) => {
    console.error('本地演示启动失败：' + error.message);
    process.exitCode = 1;
  });
  server.listen(port, '127.0.0.1', () => {
    const addr = server.address();
    if (addr && typeof addr === 'object')
      console.info('本地标注演示 http://127.0.0.1:' + addr.port + '/');
  });
}
