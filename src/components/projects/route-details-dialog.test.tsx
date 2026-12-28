import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RouteDetailsDialog } from './route-details-dialog';

describe('RouteDetailsDialog', () => {
  it('renders a single trigger button and modal dialog wrapping route management content', () => {
    const html = renderToStaticMarkup(
      <RouteDetailsDialog badge="新增 3 题">
        <section>
          <h3>板块职责</h3>
          <p>负责核心业务链路设计与高可用保障</p>
        </section>
      </RouteDetailsDialog>,
    );

    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('路线详情与管理');
    expect(html).toContain('新增 3 题');
    expect(html).toContain('<dialog');
    expect(html).toContain('aria-label="关闭"');
    expect(html).toContain('板块职责');
    expect(html).toContain('负责核心业务链路设计与高可用保障');
  });

  it('omits the optional badge when not provided', () => {
    const html = renderToStaticMarkup(
      <RouteDetailsDialog label="路线管理" title="路线管理">
        <p>路线依据内容</p>
      </RouteDetailsDialog>,
    );

    expect(html).toContain('路线管理');
    expect(html).toContain('路线依据内容');
    expect(html).not.toContain('bg-primary-soft');
  });
});
