import type { WidgetCue } from './lesson-widget';

// A fixed, neutral widget used by offline generation, tests and the /dev/ui stage preview (O1-25).
// It follows the same contract the widget prompt asks for; it is not derived from any lesson.

export const sampleWidgetNarration =
  '先看每批处理多少项。需要的批数跟着它变。把每批换成 6 项，正好分 4 批。';

export const sampleWidgetCues: (WidgetCue | null)[] = [
  { action: 'highlight', target: 'batch-slider' },
  { action: 'reveal', target: 'batches-display' },
  { action: 'setState', state: { batch: 6 } },
];

export const sampleWidgetDescription =
  '拖动滑块改变每批处理的数量，下方显示 24 项工作要分几批、最后一批有几项。';

export const sampleWidgetHtml = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>分批处理</title>
<style>
  body { font-size: 15px; line-height: 1.6; padding: 16px; }
  .row { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; }
  label { font-weight: 600; }
  input[type="range"] { width: min(100%, 280px); accent-color: var(--primary); }
  .result { margin-top: 12px; padding: 12px; border-radius: 10px; background: var(--muted); }
  #batches-display { color: var(--primary); font-size: 22px; font-weight: 700; }
  .bars { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 12px; }
  .bar { height: 14px; border-radius: 4px; background: var(--primary-soft); border: 1px solid var(--border); }
  button { min-height: 36px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--border-strong);
    background: var(--card); color: var(--foreground); font: inherit; cursor: pointer; }
  button:focus-visible, input:focus-visible { outline: 3px solid var(--primary); outline-offset: 2px; }
</style>
</head>
<body>
<script type="application/json" id="widget-config">{"type":"simulation","title":"分批处理 24 项工作","state":{"batch":5},"summary":"每批 5 项时，24 项工作要分 5 批，最后一批 4 项。","targets":[{"id":"batch-slider","label":"每批数量"},{"id":"batches-display","label":"需要的批数"},{"id":"last-batch","label":"最后一批"}]}</script>
<div class="row">
  <label for="batch-slider">每批处理</label>
  <input id="batch-slider" type="range" min="1" max="12" value="5">
  <span id="batch-value" aria-live="polite">5 项</span>
</div>
<div class="result">
  <div>共 24 项工作，需要 <span id="batches-display">5</span> 批</div>
  <div id="last-batch">最后一批 4 项</div>
</div>
<div class="bars" id="bars" aria-hidden="true"></div>
<div class="row" style="margin-top: 12px"><button id="reset-btn" type="button">恢复初始</button></div>
<script>
(function () {
  var total = 24, initial = 5, batch = initial;
  var slider = document.getElementById('batch-slider');
  function count() { return Math.ceil(total / batch); }
  function last() { return total - batch * (count() - 1); }
  function render() {
    slider.value = String(batch);
    document.getElementById('batch-value').textContent = batch + ' 项';
    document.getElementById('batches-display').textContent = String(count());
    document.getElementById('last-batch').textContent = '最后一批 ' + last() + ' 项';
    var bars = document.getElementById('bars');
    bars.textContent = '';
    for (var i = 0; i < count(); i++) {
      var bar = document.createElement('span');
      bar.className = 'bar';
      bar.style.width = (i === count() - 1 ? last() : batch) * 10 + 'px';
      bars.appendChild(bar);
    }
  }
  function summary() {
    return '每批 ' + batch + ' 项时，24 项工作要分 ' + count() + ' 批，最后一批 ' + last() + ' 项。';
  }
  slider.addEventListener('input', function () { batch = Number(slider.value); render(); PrepLoop.changed(); });
  document.getElementById('reset-btn').addEventListener('click', function () { batch = initial; render(); PrepLoop.changed(); });
  render();
  PrepLoop.register({
    state: function () { return { summary: summary(), values: { batch: batch } }; },
    setState: function (values) {
      if (typeof values.batch === 'number') { batch = Math.min(12, Math.max(1, Math.round(values.batch))); render(); }
    },
    reset: function () { batch = initial; render(); }
  });
})();
</script>
</body>
</html>
`;
