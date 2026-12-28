import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { WorkspaceHeader } from './workspace-header';

const { location } = vi.hoisted(() => ({ location: { path: '/projects' } }));
vi.mock('next/navigation', () => ({ usePathname: () => location.path }));

function renderHeader(path: string, keyNotice?: 'demo' | 'missing') {
  location.path = path;
  return renderToStaticMarkup(<WorkspaceHeader keyNotice={keyNotice} />);
}

describe('WorkspaceHeader', () => {
  it('renders unified v2 global nav labels and visible mobile short text without unlabeled icons', () => {
    const html = renderHeader('/projects');
    expect(html).toContain('href="/projects"');
    expect(html).toContain('href="/account/materials"');
    expect(html).toContain('href="/interviews"');
    expect(html).toContain('项目');
    expect(html).toContain('题库与面经');
    expect(html).toContain('全部记录');
    expect(html).toContain('我的账户');
    // Mobile labels stay visible as crisp short text instead of collapsing into mystery icons.
    expect(html).toContain('>题库<');
    expect(html).toContain('>记录<');
    expect(html).toContain('>账户<');
    expect(html).toContain('aria-label="主题：跟随系统（点击切换为浅色）"');
    expect(html).not.toContain('max-[570px]:sr-only');
  });

  it('matches account sub-routes and keeps a single active destination on /account/materials', () => {
    for (const accountPath of ['/account', '/account/settings']) {
      const html = renderHeader(accountPath);
      const active = html.match(/<a [^>]*aria-current="page"[^>]*>.*?<\/a>/g);
      expect(active).toHaveLength(1);
      expect(active![0]).toContain('href="/account"');
    }

    for (const materialsPath of ['/account/materials', '/account/materials/mat-1']) {
      const html = renderHeader(materialsPath);
      const active = html.match(/<a [^>]*aria-current="page"[^>]*>.*?<\/a>/g);
      expect(active).toHaveLength(1);
      expect(active![0]).toContain('href="/account/materials"');
      expect(active![0]).toContain('题库与面经');
    }
  });

  it('treats all /projects/[projectId]/** sub-routes including skills and documents as studio without duplicate breadcrumbs', () => {
    for (const studioPath of [
      '/projects/p1',
      '/projects/p1/skills',
      '/projects/p1/skills/backend.cache',
      '/projects/p1/documents/resume',
      '/projects/p1/materials',
      '/projects/p1/history',
    ]) {
      const html = renderHeader(studioPath);
      expect(html).not.toContain('aria-label="面包屑"');
      const active = html.match(/<a [^>]*aria-current="page"[^>]*>.*?<\/a>/g);
      expect(active).toHaveLength(1);
      expect(active![0]).toContain('href="/projects"');
    }
  });

  it('keeps breadcrumbs on /projects/new and /learning', () => {
    const newProject = renderHeader('/projects/new');
    expect(newProject).toContain('aria-label="面包屑"');
    expect(newProject).toContain('新建项目');

    const learning = renderHeader('/learning');
    expect(learning).toContain('aria-label="面包屑"');
    expect(learning).toContain('学习空间');
    expect(learning).not.toContain('<span aria-current="page">我的账户</span>');
  });
});
