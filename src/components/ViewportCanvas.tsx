import React, { useEffect, useRef, useState } from 'react';
import type { ChartSpec, HeatmapSpec, HodgeDiamondData } from '../engines/types';
import { formatTick, xInterval, yInterval } from './chartScale';

function ChartCanvas({ chart }: { chart: ChartSpec }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hoverText, setHoverText] = useState<string>('');
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const [zoom, setZoom] = useState<[number, number] | null>(null); // normalized [0..1, 0..1] X window

  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  const toggleSeries = (name: string) => {
    setHidden((prev) => ({ ...prev, [name]: !prev[name] }));
  };

  const draw = (hoverX?: number) => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;

    const W = c.width;
    const H = c.height;
    const padL = 58;
    const padR = chart.yRightLabel ? 58 : 20;
    const padT = 30;
    const padB = 38;
    const pw = W - padL - padR;
    const ph = H - padT - padB;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#070b13';
    ctx.fillRect(0, 0, W, H);

    const visibleSeries = chart.series.filter((s) => !hidden[s.name]);
    const [fullXMin, fullXMax] = xInterval(visibleSeries);
    const xMin = zoom ? fullXMin + zoom[0] * (fullXMax - fullXMin) : fullXMin;
    const xMax = zoom ? fullXMin + zoom[1] * (fullXMax - fullXMin) : fullXMax;

    const log = chart.yLog ?? false;
    const [yLMin, yLMax] = yInterval(visibleSeries.filter((s) => s.yAxis !== 'right'), [xMin, xMax], log);
    const [yRMin, yRMax] = yInterval(visibleSeries.filter((s) => s.yAxis === 'right'), [xMin, xMax], log);

    const toX = (x: number) => padL + ((x - xMin) / (xMax - xMin)) * pw;
    const toYL = (y: number) => {
      const yv = chart.yLog ? Math.log10(y) : y;
      return padT + ph - ((yv - yLMin) / (yLMax - yLMin)) * ph;
    };
    const toYR = (y: number) => padT + ph - ((y - yRMin) / (yRMax - yRMin)) * ph;

    // Grid lines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    ctx.font = '11px ui-monospace, SFMono-Regular, monospace';
    ctx.fillStyle = '#94a3b8';

    for (let i = 0; i <= 4; i++) {
      const py = padT + (i / 4) * ph;
      ctx.beginPath(); ctx.moveTo(padL, py); ctx.lineTo(padL + pw, py); ctx.stroke();
      const val = yLMax - (i / 4) * (yLMax - yLMin);
      const label = chart.yLog ? `1e${val.toFixed(1)}` : formatTick(val, yLMax - yLMin);
      ctx.textAlign = 'right';
      ctx.fillText(label, padL - 6, py + 4);
      if (chart.yRightLabel) {
        const valR = yRMax - (i / 4) * (yRMax - yRMin);
        ctx.textAlign = 'left';
        ctx.fillText(formatTick(valR, yRMax - yRMin), padL + pw + 6, py + 4);
      }
    }
    for (let i = 0; i <= 5; i++) {
      const px = padL + (i / 5) * pw;
      ctx.beginPath(); ctx.moveTo(px, padT); ctx.lineTo(px, padT + ph); ctx.stroke();
      const val = xMin + (i / 5) * (xMax - xMin);
      ctx.textAlign = 'center';
      ctx.fillText(formatTick(val, xMax - xMin), px, H - 18);
    }

    // Clipped plot region
    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, padT, pw, ph);
    ctx.clip();

    if (!chart.yLog && yLMin < 0 && yLMax > 0) {
      const y0 = toYL(0);
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
      ctx.beginPath(); ctx.moveTo(padL, y0); ctx.lineTo(padL + pw, y0); ctx.stroke();
    }

    if (chart.vLines) {
      for (const vl of chart.vLines) {
        if (vl.x < xMin || vl.x > xMax) continue;
        const px = toX(vl.x);
        ctx.save();
        ctx.strokeStyle = vl.color;
        ctx.setLineDash([4, 4]);
        ctx.beginPath(); ctx.moveTo(px, padT); ctx.lineTo(px, padT + ph); ctx.stroke();
        ctx.fillStyle = vl.color;
        ctx.textAlign = 'left';
        ctx.fillText(vl.label, px + 4, padT + 14);
        ctx.restore();
      }
    }

    for (const series of visibleSeries) {
      // A logarithmic axis has no place for values that are not positive.
      const s = chart.yLog ? { ...series, points: series.points.filter((p) => p.y > 0) } : series;
      const toY = s.yAxis === 'right' ? toYR : toYL;
      ctx.save();
      ctx.strokeStyle = s.color;
      ctx.fillStyle = s.color;
      if (s.mode === 'bar') {
        const bw = Math.max(4, (pw / Math.max(8, s.points.length)) * 0.72);
        ctx.globalAlpha = 0.75;
        for (const p of s.points) {
          if (p.x < xMin || p.x > xMax) continue;
          const px = toX(p.x) - bw / 2;
          const py = toY(p.y);
          ctx.fillRect(px, py, bw, Math.max(1, padT + ph - py));
        }
      } else if (s.mode === 'scatter') {
        for (const p of s.points) {
          if (p.x < xMin || p.x > xMax) continue;
          ctx.beginPath();
          ctx.arc(toX(p.x), toY(p.y), 2.8, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        ctx.lineWidth = 2;
        if (s.mode === 'dashed') ctx.setLineDash([6, 4]);
        ctx.beginPath();
        let started = false;
        for (const p of s.points) {
          const px = toX(p.x), py = toY(p.y);
          if (!started) { ctx.moveTo(px, py); started = true; } else ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.lineWidth = 1.2;
        for (const p of s.points) {
          if (p.yErr && p.yErr > 0 && p.x >= xMin && p.x <= xMax) {
            const px = toX(p.x);
            const yHi = toY(p.y + p.yErr);
            const yLo = chart.yLog && p.y <= p.yErr ? padT + ph : toY(p.y - p.yErr); // down to zero: no end on this axis
            ctx.beginPath();
            ctx.moveTo(px, yHi); ctx.lineTo(px, yLo);
            ctx.moveTo(px - 3, yHi); ctx.lineTo(px + 3, yHi);
            ctx.moveTo(px - 3, yLo); ctx.lineTo(px + 3, yLo);
            ctx.stroke();
          }
        }
      }
      ctx.restore();
    }

    // Hover crosshair + glowing markers on each visible series
    if (hoverX !== undefined && hoverX >= padL && hoverX <= padL + pw) {
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.35)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(hoverX, padT); ctx.lineTo(hoverX, padT + ph); ctx.stroke();
      ctx.setLineDash([]);
      const xVal = xMin + ((hoverX - padL) / pw) * (xMax - xMin);
      const parts: string[] = [`x=${xVal.toFixed(3)}`];
      for (const series of visibleSeries) {
        const s = chart.yLog ? { ...series, points: series.points.filter((p) => p.y > 0) } : series;
        if (!s.points.length) continue;
        let best = s.points[0];
        let bestD = Math.abs(best.x - xVal);
        for (const p of s.points) {
          const d = Math.abs(p.x - xVal);
          if (d < bestD) { bestD = d; best = p; }
        }
        const toY = s.yAxis === 'right' ? toYR : toYL;
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(toX(best.x), toY(best.y), 4.2, 0, Math.PI * 2);
        ctx.fill();
        parts.push(`${s.name}: ${best.y !== 0 && Math.abs(best.y) < 1e-3 ? best.y.toExponential(3) : best.y.toFixed(4)}`);
      }
      setHoverText(parts.join('  |  '));
    }
    ctx.restore();

    ctx.fillStyle = '#cbd5e1';
    ctx.textAlign = 'center';
    ctx.fillText(chart.xLabel, padL + pw / 2, H - 4);
    if (chart.yRightLabel) {
      ctx.textAlign = 'right';
      ctx.fillText(`${chart.yRightLabel} ↑`, W - 4, H - 4);
    }
    ctx.textAlign = 'left';
    ctx.fillText(`↑ ${chart.yLabel}`, 4, H - 4);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.fillText(chart.title + (zoom ? '  [Zoomed — double-click to reset]' : ''), padL, 18);
  };

  useEffect(() => {
    setZoom(null);
  }, [chart]);

  useEffect(() => {
    draw();
  }, [chart, hidden, zoom]);

  // React registers wheel listeners as passive, and then the page would scroll while the chart zooms.
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const onWheel = (e: WheelEvent) => {
      if (e.deltaY > 0 && !zoomRef.current) return; // nothing to zoom out of: let the page scroll
      e.preventDefault();
      const rect = c.getBoundingClientRect();
      const f = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      setZoom((prev) => {
        const [z0, z1] = prev ?? [0, 1];
        const span = z1 - z0;
        const nextSpan = Math.max(0.05, Math.min(1, span * (e.deltaY < 0 ? 0.78 : 1.28)));
        const start = Math.max(0, Math.min(1 - nextSpan, z0 + f * (span - nextSpan)));
        return nextSpan >= 0.99 ? null : [start, start + nextSpan];
      });
    };
    c.addEventListener('wheel', onWheel, { passive: false });
    return () => c.removeEventListener('wheel', onWheel);
  }, []);

  return (
    <div className="chart-card">
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={`${chart.title}: ${chart.series.map((s) => s.name).join(', ')}. The values are in the CSV export.`}
        width={680}
        height={240}
        onDoubleClick={() => setZoom(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const scaleX = e.currentTarget.width / rect.width;
          draw((e.clientX - rect.left) * scaleX);
        }}
        onMouseLeave={() => {
          setHoverText('');
          draw();
        }}
      />
      <div className="chart-legend">
        <div className="legend-items">
          {chart.series.map((s) => (
            <button
              key={s.name}
              className={`legend-pill-btn${hidden[s.name] ? ' is-hidden' : ''}`}
              aria-pressed={!hidden[s.name]}
              onClick={() => toggleSeries(s.name)}
              title="Click to toggle series visibility"
            >
              <i style={{ background: s.color }} />
              {s.name}{s.yAxis === 'right' ? ' (right axis)' : ''}
            </button>
          ))}
          {zoom && <button className="legend-pill-btn" onClick={() => setZoom(null)}>Reset Zoom</button>}
        </div>
        {hoverText && <span className="hover-readout">{hoverText}</span>}
      </div>
    </div>
  );
}

function HodgeDiamondView({ data }: { data: HodgeDiamondData }) {
  const { dim, h, fermatInfo } = data;
  const [selectedCell, setSelectedCell] = useState<[number, number] | null>(
    dim % 2 === 0 ? [dim / 2, dim / 2] : [dim, 0]
  );

  const rows: { k: number; entries: { p: number; q: number; val: number; isMiddle: boolean }[] }[] = [];
  for (let k = 2 * dim; k >= 0; k--) {
    const entries: { p: number; q: number; val: number; isMiddle: boolean }[] = [];
    for (let p = Math.min(dim, k); p >= Math.max(0, k - dim); p--) {
      const q = k - p;
      entries.push({ p, q, val: h[p][q], isMiddle: dim % 2 === 0 && p === dim / 2 && q === dim / 2 });
    }
    rows.push({ k, entries });
  }

  return (
    <div className="chart-card hodge-card">
      <div className="card-subhead">
        Interactive Hodge Diamond h^(p,q)(X) — Click any entry to highlight Hodge &amp; Serre duals
      </div>
      <div className="diamond-grid">
        {rows.map((r) => (
          <div key={r.k} className="diamond-row">
            {r.entries.map((e) => {
              const isSel = selectedCell && selectedCell[0] === e.p && selectedCell[1] === e.q;
              const isSym = selectedCell && selectedCell[0] === e.q && selectedCell[1] === e.p && !isSel;
              const isSerre = selectedCell && selectedCell[0] === dim - e.p && selectedCell[1] === dim - e.q && !isSel;
              return (
                <button
                  key={`${e.p}-${e.q}`}
                  className={`diamond-cell${e.isMiddle ? ' middle-hkk' : ''}${isSel ? ' d-sel' : ''}${isSym ? ' d-sym' : ''}${isSerre ? ' d-serre' : ''}`}
                  title={`h^{${e.p},${e.q}} = ${e.val}`}
                  aria-label={`h^{${e.p},${e.q}} = ${e.val}`}
                  aria-pressed={Boolean(isSel)}
                  onClick={() => setSelectedCell([e.p, e.q])}
                >
                  {e.val}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      {selectedCell && (
        <div className="fermat-box">
          Selected: <strong>h^({selectedCell[0]},{selectedCell[1]}) = {h[selectedCell[0]][selectedCell[1]]}</strong>
          {'  •  '}Hodge conjugate: <strong>h^({selectedCell[1]},{selectedCell[0]}) = {h[selectedCell[1]][selectedCell[0]]}</strong>
          {'  •  '}Serre dual: <strong>h^({dim - selectedCell[0]},{dim - selectedCell[1]}) = {h[dim - selectedCell[0]][dim - selectedCell[1]]}</strong>
        </div>
      )}
      {fermatInfo && (
        <div className="fermat-box">
          <strong>Fermat X_{fermatInfo.degree} ⊂ ℂℙ^{fermatInfo.ambientDim}:</strong>{' '}
          {fermatInfo.totalHodgeTuples > 0
            ? `Shioda primitive Hodge tuples = ${fermatInfo.totalHodgeTuples} (linear-subspace cycles = ${fermatInfo.linearCycleRank})`
            : 'no Hodge classes are counted for this dimension and degree'}
          {fermatInfo.periodIntegral && (
            <div className="mono-line">
              Fermat curve of degree {fermatInfo.degree}: {fermatInfo.periodIntegral.label} ≈ {fermatInfo.periodIntegral.re.toFixed(10)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function ViewportCanvas({
  charts,
  hodgeDiamond,
  table,
}: {
  charts: ChartSpec[];
  heatmap?: HeatmapSpec;
  hodgeDiamond?: HodgeDiamondData;
  table?: { title: string; columns: string[]; rows: (string | number)[][] };
}) {
  return (
    <div className="viewport-grid">
      {/* The key drops the selected cell with the dimension: h^(4,4) does not exist on a curve. */}
      {hodgeDiamond && <HodgeDiamondView key={hodgeDiamond.dim} data={hodgeDiamond} />}
      {charts.map((c) => (
        <ChartCanvas key={c.id} chart={c} />
      ))}
      {table && (
        <div className="chart-card table-card">
          <div className="card-subhead">{table.title}</div>
          <table className="data-table">
            <thead>
              <tr>
                {table.columns.map((col) => <th key={col}>{col}</th>)}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row, idx) => (
                <tr key={idx}>
                  {row.map((cell, ci) => <td key={ci}>{cell}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
