import type { ChartSeries } from '../engines/types';

export type Interval = [number, number];

/**
 * Axis label with enough decimals to tell neighbouring labels on an axis of length `span` apart,
 * but never more than `room` characters: a longer one would lose its first digits at the border.
 */
export function formatTick(value: number, span: number, room = 7): string {
  if (Math.abs(value) < span * 1e-9) return '0';
  if (Math.max(Math.abs(value), span) >= 1e-2) {
    for (let digits = Math.max(0, Math.min(5, 2 - Math.floor(Math.log10(span)))); digits >= 0; digits--) {
      const text = value.toFixed(digits).replace(/^-(?=[0.]+$)/, ''); // no "-0.00"
      if (text.length <= room) return text;
    }
  }
  const text = value.toExponential(1);
  return text.length <= room ? text : value.toExponential(0);
}

/** Widens an interval without length, or one that only holds rounding noise, so that a constant looks constant. */
export function readableInterval([lo, hi]: Interval): Interval {
  const size = Math.max(Math.abs(lo), Math.abs(hi));
  if (hi - lo > 1e-4 * size) return [lo, hi];
  const mid = (lo + hi) / 2, half = size > 0 ? 0.01 * size : 0.5;
  return [mid - half, mid + half];
}

const usable = (p: { x: number; y: number }) => Number.isFinite(p.x) && Number.isFinite(p.y);

/** Distance between neighbouring bars. */
function barSpacing(s: ChartSeries): number {
  return s.points.length > 1 ? Math.abs(s.points[1].x - s.points[0].x) : 1;
}

/** Full range of the x axis. Bars need half a bar more on each side. */
export function xInterval(series: ChartSeries[]): Interval {
  let lo = Infinity, hi = -Infinity;
  for (const s of series) {
    const margin = s.mode === 'bar' ? barSpacing(s) / 2 : 0;
    for (const p of s.points) {
      if (!usable(p)) continue;
      lo = Math.min(lo, p.x - margin);
      hi = Math.max(hi, p.x + margin);
    }
  }
  if (lo > hi) return [0, 1];
  return hi > lo ? [lo, hi] : [lo, lo + 1];
}

/** Range of one y axis inside the x window, with room above and below. Bars stand on zero. */
export function yInterval(series: ChartSeries[], [x0, x1]: Interval, log: boolean): Interval {
  let lo = Infinity, hi = -Infinity;
  for (const s of series) {
    for (const p of s.points) {
      if (!usable(p) || p.x < x0 || p.x > x1 || (log && p.y <= 0)) continue;
      const y = log ? Math.log10(p.y) : p.y;
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
  }
  if (lo > hi) return [-0.08, 1.08];
  const bars = !log && series.some((s) => s.mode === 'bar');
  if (bars) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
  // On a logarithmic axis lo and hi are exponents, and a small difference between them is real.
  [lo, hi] = log ? (hi > lo ? [lo, hi] : [lo - 0.5, hi + 0.5]) : readableInterval([lo, hi]);
  const pad = (hi - lo) * 0.08;
  return [bars && lo === 0 ? 0 : lo - pad, bars && hi === 0 ? 0 : hi + pad];
}
