// The tutor emits a bounded Mermaid dialect: labelled nodes and edges, or participants and messages.
const node = /^([A-Za-z][A-Za-z0-9_]*)\["([^"<>\[\]{};&\\]{1,60})"\]$/u;
const edge = /^([A-Za-z][A-Za-z0-9_]*)\s+-->\s+([A-Za-z][A-Za-z0-9_]*)$/u;
const participant = /^participant ([A-Za-z][A-Za-z0-9_]*) as ([^<>;&\\]{1,40})$/u;
const message =
  /^([A-Za-z][A-Za-z0-9_]*)(?:->>|-->>)([A-Za-z][A-Za-z0-9_]*):\s*([^<>;&\\]{1,85})$/u;

function validSyntax(code: string) {
  const [header, ...lines] = code
    .trim()
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const sequence = header === 'sequenceDiagram';
  if ((!sequence && header !== 'flowchart TD' && header !== 'flowchart LR') || lines.length > 24)
    return false;
  const nodes = new Set<string>();
  const used = new Set<string>();
  for (const line of lines) {
    const named = (sequence ? participant : node).exec(line);
    if (named) {
      if (nodes.has(named[1]!) || named[1] === 'end') return false;
      nodes.add(named[1]!);
      continue;
    }
    const link = (sequence ? message : edge).exec(line);
    if (!link) return false;
    used.add(link[1]!);
    used.add(link[2]!);
  }
  if (
    nodes.size < 2 ||
    nodes.size > 10 ||
    nodes.size !== used.size ||
    [...used].some((id) => !nodes.has(id))
  )
    return false;
  return true;
}

export async function lessonDiagramRenderer() {
  const { renderMermaidSVG } = await import('beautiful-mermaid');
  return (code: string): string | null => {
    if (!validSyntax(code)) return null;
    try {
      const svg = renderMermaidSVG(code, {
        font: 'system-ui',
        padding: 20,
        bg: 'Canvas',
        fg: 'CanvasText',
        muted: 'CanvasText',
        transparent: true,
      });
      return svg.replace(/^\s*@import url\([^\n]+\);$/gm, ':root { color-scheme: light dark; }');
    } catch {
      return null;
    }
  };
}
