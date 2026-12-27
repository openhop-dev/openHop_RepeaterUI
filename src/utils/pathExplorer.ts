import type { PathReport, StoredPath } from '@/types/pathExplorer';

export interface ExplorerPoint {
  id: string;
  x: number;
  y: number;
  local: boolean;
}

export const observerRadio = (id: string) =>
  id === 'observer:unknown' ? null : id.slice('observer:radio:'.length);

export const observerId = (path: StoredPath) =>
  path.radio_id == null ? 'observer:unknown' : `observer:radio:${path.radio_id}`;

/** Graph scope is explicit: the most observed paths and their last four hops. */
export function graphPaths(report: PathReport, limit: number, selectedPath: string | null) {
  if (selectedPath) return report.paths.filter((path) => path.id === selectedPath);
  return report.paths.slice(0, limit);
}

export function layoutPaths(paths: StoredPath[], width: number, mobile: boolean) {
  const depths = new Map<string, number>();
  for (const path of paths) {
    depths.set(observerId(path), 0);
    path.hops
      .slice(-4)
      .reverse()
      .forEach((id, index) => {
        depths.set(id, Math.min(depths.get(id) ?? Infinity, index + 1));
      });
  }
  const layers = Array.from({ length: Math.max(0, ...depths.values()) + 1 }, () => [] as string[]);
  for (const [id, depth] of depths) layers[depth]!.push(id);
  layers.forEach((layer) => layer.sort());
  const points: ExplorerPoint[] = [];
  let height = 280;
  if (mobile) {
    let y = 43;
    for (let depth = layers.length - 1; depth >= 0; depth--) {
      const ids = layers[depth]!;
      ids.forEach((id, index) => {
        const count = ids.length === 1 ? 1 : 2;
        points.push({
          id,
          local: depth === 0,
          x: count === 1 ? width / 2 : width * (index % 2 ? 0.76 : 0.24),
          y: y + Math.floor(index / 2) * 76,
        });
      });
      y += Math.max(1, Math.ceil(ids.length / 2)) * 76 + 20;
    }
    height = Math.max(280, y - 15);
  } else {
    const maxRows = Math.max(1, ...layers.map((layer) => layer.length));
    height = Math.max(350, maxRows * 74 + 48);
    layers.forEach((ids, depth) =>
      ids.forEach((id, index) =>
        points.push({
          id,
          local: depth === 0,
          x:
            layers.length === 1
              ? width / 2
              : 62 + (width - 124) * (1 - depth / (layers.length - 1)),
          y: ((index + 1) * height) / (ids.length + 1),
        }),
      ),
    );
  }
  return { points, height };
}

export function graphConnections(paths: StoredPath[], points: ExplorerPoint[]) {
  const visible = new Set(points.map((p) => p.id));
  const pairs = new Map<string, { source: string; target: string; local: boolean }>();
  for (const path of paths) {
    const chain = [...path.hops.slice(-4), observerId(path)];
    for (let i = 0; i < chain.length - 1; i++) {
      const source = chain[i]!,
        target = chain[i + 1]!;
      if (visible.has(source) && visible.has(target))
        pairs.set(`${source}>${target}`, { source, target, local: target.startsWith('observer:') });
    }
  }
  return [...pairs.values()];
}
