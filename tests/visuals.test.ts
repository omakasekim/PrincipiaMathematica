import { describe, expect, it } from 'vitest';
import { EQUATION_ATLAS } from '../src/data/equationAtlas';
import { getEquationVisualSpec, pigeonholeConflicts, satisfiableShare, type ResolvedVisualSpec } from '../src/components/EquationVisuals';
import { chartsToCsv } from '../src/engines/exportCsv';
import { encodeShareState, parseShareState } from '../src/state/shareState';

const spec = (id: number) => getEquationVisualSpec(EQUATION_ATLAS[id - 1]);
const defaults = (s: ResolvedVisualSpec) => Object.fromEntries(s.params.map((p) => [p.key, p.defaultVal]));

describe('equation visuals', () => {
  it('every slider can show its default and its maximum', () => {
    for (const eq of EQUATION_ATLAS) {
      for (const p of [...getEquationVisualSpec(eq).params, ...(eq.interactive?.params ?? [])]) {
        for (const v of [p.defaultVal, p.max]) {
          const steps = (v - p.min) / p.step;
          expect(Math.abs(steps - Math.round(steps)), `#${eq.id} ${p.key} = ${v}`).toBeLessThan(1e-9);
        }
      }
    }
  });

  it('every slider changes something that is shown', () => {
    for (const eq of EQUATION_ATLAS) {
      const s = getEquationVisualSpec(eq);
      if (s.kind === 'wave-anim' || s.kind === 'matrix2d' || s.kind === 'geometry' || s.kind === 'unit-circle' || s.kind === 'elliptic-curve') continue;
      const shown = (v: Record<string, number>) => {
        const [a, b] = s.xRange ? [s.xRange[0], s.xMaxKey ? v[s.xMaxKey] : s.xRange[1]] : [0, 0];
        const xs = s.xRange ? Array.from({ length: 12 }, (_, i) => a + ((i + 0.37) * (b - a)) / 12) : [];
        return JSON.stringify([xs.map((x) => [s.evalCurve?.(x, v), s.evalCurve2?.(x, v)]), s.evalBars?.(v), s.evalScalar?.(v)]);
      };
      const base = shown(defaults(s));
      for (const p of s.params) {
        const other = p.defaultVal === p.max ? p.min : p.max;
        expect(shown({ ...defaults(s), [p.key]: other }), `#${eq.id} ${p.key}`).not.toBe(base);
      }
    }
  });

  it('both sides of the integral theorems agree', () => {
    for (const id of [56, 57, 48]) {
      const s = spec(id);
      const bars = s.evalBars!(defaults(s));
      expect(bars[0].value, `#${id}`).toBeCloseTo(bars[bars.length - 1].value, 3);
    }
    const cauchy = spec(60);
    for (const z of [-0.8, -0.3, 0, 0.5, 0.8]) expect(cauchy.evalCurve!(z, { n: 128 })).toBeCloseTo(Math.exp(z), 6);
    expect(cauchy.evalCurve!(1.4, { n: 128 })).toBeCloseTo(0, 6);
    const residues = spec(61);
    for (const R of [0.5, 1.5, 2.6]) expect(residues.evalCurve!(R, { c: 1.5 })).toBeCloseTo(residues.evalCurve2!(R, { c: 1.5 }), 6);
    expect(spec(59).evalCurve!(6, { w: 1 })).toBeCloseTo(1, 1);
  });

  it('known values: triangle angles, roots, xi, Stirling, instanton action, Hodge numbers, N(T)', () => {
    expect(spec(9).evalScalar!({ a: 3, b: 4, C: 90 }).value).toBe('36.87° + 53.13° + 90.00° = 180.00°');
    expect(spec(22).evalScalar!({ a: 1, b: -2, c: -3 }).value).toBe('-1.0000 and 3.0000');
    expect(spec(22).evalScalar!({ a: 1, b: 0, c: 4 }).value).toBe('0.0000 ± 2.0000i');
    for (const d of [0.25, 1, 1.75]) expect(spec(80).evalCurve!(0.5 - d, {})).toBeCloseTo(spec(80).evalCurve!(0.5 + d, {}), 10);
    expect(spec(80).evalCurve!(0.5, {})).toBeCloseTo(0.4971207781883141, 10);
    expect(spec(51).evalCurve!(10, {})).toBeCloseTo(Math.log(3628800), 10);
    expect(spec(90).evalScalar!({ rho: 1 }).value).toBe('78.9568 / 78.9568');
    expect(spec(96).evalBars!({ d: 5, n: 3 }).map((b) => b.value)).toEqual([1, 101, 101, 1]);
    expect(spec(94).evalBars!({ d: 4 }).map((b) => b.value)).toEqual([1, 20, 1]);
    expect(spec(95).evalBars!({ d: 4 }).map((b) => b.value)).toEqual([20, 20]);
    expect(spec(82).evalCurve!(100, {})).toBe(29);
    expect(spec(75).evalCurve!(2, { P: 100 })).toBeCloseTo(Math.PI ** 2 / 6, 2);
    expect(spec(72).evalScalar!({ a: 3, i: 3 }).value).toBe('1');
    expect(spec(55).evalScalar!({ a: 2, b: 0, c: 0, d: -1 }).value).toBe('2.0000 and 1.0000');
    expect(spec(53).evalScalar!({ a: 0, b: -1, c: 1, d: 0 }).value).toBe('0.000 ± 1.000i');
    expect(spec(45).evalScalar!({ solid: 2 }).value).toContain('E=12');
  });

  it('zero has no sign', () => {
    for (let theta = 0; theta <= 360; theta += 5) expect(spec(46).evalScalar!({ theta, n: 1 }).value, `${theta}°`).not.toMatch(/[-−] ?0\.000/);
    expect(spec(46).evalScalar!({ theta: 180, n: 1 }).value).toBe('-1.000 + 0.000i');
  });

  it('heat and energy visuals solve their equations', () => {
    const E = spec(79);
    const v = { nu: 0.2, amp: 1.5 }, h = 1e-5;
    for (const t of [0.5, 2]) expect((E.evalCurve!(t + h, v) - E.evalCurve!(t - h, v)) / (2 * h)).toBeCloseTo(-2 * v.nu * E.evalCurve2!(t, v), 6);
  });

  it('the remark on the Goldbach formula holds for every n of the slider', () => {
    const goldbach = spec(84), above: number[] = [];
    for (let n = 10; n <= 2000; n += 2) {
      const [counted, formula] = goldbach.evalBars!({ n });
      if (formula.value > counted.value) above.push(n);
    }
    expect(above).toHaveLength(17); // for example n = 68: 2 pairs, and 2.69 from the formula
    expect(goldbach.subtitle).toContain('usually too small');
  });

  it('SAT bars are counted, not drawn from a formula', () => {
    expect(satisfiableShare(20, 2, 40)).toBeGreaterThan(0.95);
    expect(satisfiableShare(20, 7, 40)).toBeLessThan(0.1);
    for (let n = 2; n <= 7; n++) expect(pigeonholeConflicts(n).status, `${n} holes`).toBe('unsat');
  }, 60_000);
});

describe('exports', () => {
  it('CSV holds every chart and quotes names', () => {
    const line = (name: string) => ({ name, color: '', points: [{ x: 1, y: 2 }] });
    const csv = chartsToCsv([
      { id: 'a', title: 'A', xLabel: '', yLabel: '', series: [line('say "x", y')] },
      { id: 'b', title: 'B', xLabel: '', yLabel: '', series: [line('z')] },
    ] as never);
    expect(csv).toBe('chart,series,x,y,yErr\n"A","say ""x"", y",1,2,\n"B","z",1,2,\n');
  });

  it('a share link survives text outside ASCII', () => {
    const state = { viewMode: 'atlas' as const, selectedEqId: 5, lab: 'HodgeCycles' as const, params: { ciDegrees: '2，3' } as never };
    expect(parseShareState(encodeShareState(state))).toMatchObject({ viewMode: 'atlas', selectedEqId: 5, lab: 'HodgeCycles' });
  });
});
