import { BookOpen, Map, Mic, Play } from 'lucide-react';
import { PageHeader } from '../common/page-header';
import { Button } from '../ui/button';
import { Card } from '../ui/card';

export function SurfacePreview() {
  return (
    <div className="grid gap-4 p-4 sm:p-5">
      <PageHeader
        as="h2"
        eyebrow="后端开发 · 按本次目标规划"
        title="示例准备项目"
        actions={
          <Button size="sm" variant="secondary">
            <Map aria-hidden />
            查看技能地图
          </Button>
        }
      />
      <Card variant="raised" className="grid gap-3">
        <p className="text-meta text-primary-soft-foreground flex items-center gap-1.5 font-bold">
          <BookOpen aria-hidden className="size-4" />
          抬高区块 · 每页一个
        </p>
        <h3 className="text-title font-bold">下一步要做的事放在这里</h3>
        <p className="text-body text-muted-foreground">
          项目主页的“下一步”和复盘页的本场概览使用这一层。
        </p>
        <div className="flex flex-wrap gap-2">
          <Button size="lg">
            <Play aria-hidden />
            继续短课
          </Button>
          <Button size="lg" variant="ghost">
            <Mic aria-hidden />
            开始模拟面试
          </Button>
        </div>
      </Card>
      <div className="grid gap-3 sm:grid-cols-2">
        <Card className="grid gap-1">
          <h3 className="text-title font-semibold">卡片</h3>
          <p className="text-meta text-muted-foreground">路线方向、反馈卡片、侧栏。</p>
        </Card>
        <Card variant="inset" className="grid gap-1">
          <h3 className="text-title font-semibold">次级底</h3>
          <p className="text-meta text-muted-foreground">原话、评价依据、信息不足的反馈。</p>
        </Card>
      </div>
    </div>
  );
}
