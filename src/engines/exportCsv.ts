import type { ChartSpec } from './types';

const quote = (s: string) => `"${s.replace(/"/g, '""')}"`;

/** All charts of a result in one table. */
export function chartsToCsv(charts: ChartSpec[]): string {
  const lines = ['chart,series,x,y,yErr'];
  for (const c of charts) {
    for (const s of c.series) {
      for (const p of s.points) lines.push([quote(c.title), quote(s.name), p.x, p.y, p.yErr ?? ''].join(','));
    }
  }
  return lines.join('\n') + '\n';
}
