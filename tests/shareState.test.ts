import { describe, expect, it } from 'vitest';
import { EQUATION_ATLAS } from '../src/data/equationAtlas';
import { runGoldbachSieves } from '../src/engines/goldbachSieves';
import { runPvsNPWitness } from '../src/engines/pVsNpWitness';
import { runYangMillsGap } from '../src/engines/yangMillsGap';
import { runZetaZero } from '../src/engines/zetaZero';
import { ATLAS_SIZE, DEFAULT_ALL, LAB_IDS, parseShareState, sanitizeParams } from '../src/state/shareState';

const enc = (o: unknown) => btoa(JSON.stringify(o));

describe('share-link state', () => {
  it('an unknown lab is dropped instead of blanking the app', () => {
    expect(parseShareState(enc({ lab: 'Nope', params: { x: 1 } }))).toEqual({});
  });

  it('out-of-range or mistyped parameters fall back to the defaults', () => {
    const s = parseShareState(enc({ lab: 'GoldbachSieves', params: { nMax: 1e10, circleN: 'abc', arcSamples: 450 } }));
    expect(s.params).toEqual({ ...DEFAULT_ALL.GoldbachSieves, arcSamples: 450 });
    const v = sanitizeParams('VortexBlowup', { gridN: 4096, preset: 'dipole', __proto__: { tEnd: 99 } });
    expect(v).toEqual({ ...DEFAULT_ALL.VortexBlowup, preset: 'dipole' });
    expect(sanitizeParams('YangMillsGap', { dim: 4, latticeL: 7 }).latticeL).toBe(5);
    expect(sanitizeParams('ZetaZero', { tMin: 200, tMax: 30 })).toEqual(DEFAULT_ALL.ZetaZero);
  });

  it('a link gives no parameter that the solver would change without a word', () => {
    const ym = sanitizeParams('YangMillsGap', { dim: 2, latticeL: 3, betaSteps: 24, thermSweeps: 0, measSweeps: 6 });
    expect(runYangMillsGap(ym).charts[0].series[0].points).toHaveLength(ym.betaSteps);
    const sat = sanitizeParams('PvsNPWitness', { mode: 'xorsat', alphaMin: 0.3, alphaMax: 1.4, alphaSteps: 40, trialsPerAlpha: 6 });
    expect(runPvsNPWitness(sat).charts[0].series[0].points).toHaveLength(sat.alphaSteps);
    const zeta = sanitizeParams('ZetaZero', { tMin: 20, tMax: 21, samples: 4000 });
    const curve = runZetaZero(zeta).charts[0].series[0].points;
    expect([curve.length - 1, curve[0].x, curve[curve.length - 1].x]).toEqual([zeta.samples, zeta.tMin, zeta.tMax]);
    const gold = sanitizeParams('GoldbachSieves', { nMax: 1001, circleN: 4000 });
    expect(runGoldbachSieves(gold).summary['Max Even N']).toBe(gold.nMax);
  });

  it('every default and every UI preset round-trips unchanged', () => {
    for (const lab of LAB_IDS) expect(sanitizeParams(lab, DEFAULT_ALL[lab])).toEqual(DEFAULT_ALL[lab]);
    const presets = [
      ['ZetaZero', { tMin: 100, tMax: 165, samples: 1200, gueCount: 120 }],
      ['GoldbachSieves', { nMax: 50000, circleN: 2500, arcSamples: 450 }],
      ['PvsNPWitness', { ...DEFAULT_ALL.PvsNPWitness, mode: 'xorsat', k: 3, numVars: 40, alphaMin: 0.4, alphaMax: 1.4 }],
      ['YangMillsGap', { ...DEFAULT_ALL.YangMillsGap, dim: 3, latticeL: 5, betaMin: 0.4, betaMax: 3.6 }],
      ['HodgeCycles', { ...DEFAULT_ALL.HodgeCycles, mode: 'hypersurface', dim: 4, degree: 4 }],
      ['VortexBlowup', { ...DEFAULT_ALL.VortexBlowup, preset: 'anti-parallel', viscosity: 0.015, tEnd: 1.2 }],
    ] as const;
    for (const [lab, p] of presets) expect(sanitizeParams(lab, p)).toEqual(p);
  });

  it('equation ids are kept only when they exist, and junk input yields nothing', () => {
    expect(EQUATION_ATLAS.map((e) => e.id).sort((a, b) => a - b)).toEqual(Array.from({ length: ATLAS_SIZE }, (_, i) => i + 1));
    const s = parseShareState(enc({ viewMode: 'atlas', selectedEqId: 81, pinnedEqIds: [46, 46, 0, 101, '5', 95] }));
    expect(s).toEqual({ viewMode: 'atlas', selectedEqId: 81, pinnedEqIds: [46, 95] });
    expect(parseShareState('%%%')).toEqual({});
    expect(parseShareState(enc(null))).toEqual({});
    expect(parseShareState('A'.repeat(10000))).toEqual({});
  });
});
