import { describe, expect, it } from 'vitest';
import * as zeta from '../src/engines/zetaZero';
import * as gold from '../src/engines/goldbachSieves';
import * as sat from '../src/engines/pVsNpWitness';
import * as ym from '../src/engines/yangMillsGap';
import * as hodge from '../src/engines/hodgeCycles';
import * as fluid from '../src/engines/vortexBlowup';

/** Small deterministic generator. */
function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
}

describe('zeta against published zeros (A. Odlyzko)', () => {
  // gamma_1, 2, 10, 29, 100 to nine decimals.
  const known: [number, number][] = [[1, 14.134725142], [2, 21.022039639], [10, 49.773832478], [29, 98.831194218], [100, 236.524229666]];

  it('finds zeros to nine decimals at every height, with their true index', () => {
    const res = zeta.runZetaZero({ tMin: 10, tMax: 240, samples: 900, gueCount: 30 });
    const row = new Map(zeta.findZeros(10, 240, 900).zeros.map((z, i) => [i + 1, z]));
    for (const [n, g] of known) expect(row.get(n)).toBeCloseTo(g, 8);
    expect(res.summary['Zeros Detected']).toBe(102); // gamma_102 = 239.555
    const late = zeta.runZetaZero({ tMin: 98, tMax: 110, samples: 300, gueCount: 30 });
    expect(late.table!.rows[0][0]).toBe(29);
    expect(late.invariants.every((i) => i.passed)).toBe(true);
  });

  it('counts zeros by the argument principle: N(100) = 29, N(200) = 79', () => {
    expect(zeta.countZerosBelow(100)).toBe(29);
    expect(zeta.countZerosBelow(200)).toBe(79);
    expect(zeta.countZerosBelow(14)).toBe(0);
  });

  it('knows zeta(2), zeta(1/2) and the pole-free value zeta(1/2 + 14.1347...i) = 0', () => {
    expect(zeta.zetaAt(2, 0).re).toBeCloseTo(Math.PI ** 2 / 6, 12);
    expect(zeta.zetaAt(0.5, 0).re).toBeCloseTo(-1.4603545088095868, 12);
    expect(Math.hypot(...Object.values(zeta.zetaAt(0.5, 14.134725141734694)))).toBeLessThan(1e-12);
  });

  it('Riemann-Siegel with C0 and C1 stays close, also next to p = 1/4 and 3/4', () => {
    for (let t = 30; t < 400; t += 0.37) expect(Math.abs(zeta.riemannSiegelZ(t) - zeta.hardyZ(t))).toBeLessThan(0.01);
    for (const N of [2, 3, 5]) for (const p of [0.25, 0.75]) for (const e of [0, 1e-7, -1e-7, 1e-4]) {
      const t = 2 * Math.PI * (N + p + e) ** 2;
      expect(Math.abs(zeta.riemannSiegelZ(t) - zeta.hardyZ(t))).toBeLessThan(0.01);
    }
  });
});

describe('Goldbach', () => {
  it('counts every even number, draws the baseline and both bands for each range', () => {
    for (const nMax of [1000, 1800, 12000, 18000, 36000]) {
      const res = gold.runGoldbachSieves({ nMax, circleN: 600, arcSamples: 120 });
      const [zero, rest, base] = res.charts[0].series;
      expect(zero.points.length, `n = 0 mod 6 for ${nMax}`).toBeGreaterThan(20);
      expect(rest.points.length).toBeGreaterThan(20);
      expect(base.points.length).toBeGreaterThan(20);
      expect(String(res.summary['Even n Checked'])).toBe(String(nMax / 2 - 1));
    }
  });

  it('all counts agree with a direct search', () => {
    const { isPrime, primes } = gold.sievePrimes(3000);
    const all = gold.goldbachCounts(3000, primes);
    for (let n = 4; n <= 3000; n += 2) expect(all[n]).toBe(gold.goldbachCount(n, isPrime, primes));
  });

  it('the circle method uses its own N, also above the range of the comet', () => {
    const chart = gold.runGoldbachSieves({ nMax: 1000, circleN: 4000, arcSamples: 120 }).charts[1];
    const theta = gold.sievePrimes(4000).primes.reduce((a, p) => a + Math.log(p), 0);
    expect(chart.title).toContain('S(α; 4000)');
    expect(chart.series[0].points[0].y).toBeCloseTo(theta, 8); // 3911.1, not 956.2 for N = 1000
  });

  it('does not take the arc at 1/6 (height N/2) for a minor arc', () => {
    const res = gold.runGoldbachSieves({ nMax: 6000, circleN: 4000, arcSamples: 800 });
    expect(Number(res.summary['S(0) / Minor Arc Max'])).toBeGreaterThan(4);
  });
});

describe('SAT', () => {
  const brute = (n: number, clauses: number[][]) => {
    for (let m = 0; m < 1 << n; m++) if (clauses.every((c) => c.some((l) => ((m >> (l >> 1)) & 1) === ((l & 1) ^ 1)))) return true;
    return false;
  };

  it('agrees with exhaustive search on 1500 random formulas, also with constant restarts', () => {
    const r = rng(11);
    for (let i = 0; i < 1500; i++) {
      const n = 4 + Math.floor(r() * 8);
      const m = Math.floor(n * (1 + r() * 5));
      const clauses = Array.from({ length: m }, () => Array.from({ length: 1 + Math.floor(r() * 3) }, () => Math.floor(r() * 2 * n)));
      const res = sat.solveCdcl(n, clauses, 20000, i % 2 ? 1 : 64);
      expect(res.status).toBe(brute(n, clauses) ? 'sat' : 'unsat');
      if (res.model) expect(sat.verifySatModel(clauses, res.model)).toBe(true);
    }
  });

  it('calls an unfinished search unknown, not unsatisfiable', () => {
    // Pigeonhole: 7 pigeons, 6 holes.
    const v = (p: number, h: number) => 2 * (p * 6 + h);
    const clauses: number[][] = [];
    for (let p = 0; p < 7; p++) clauses.push(Array.from({ length: 6 }, (_, h) => v(p, h)));
    for (let h = 0; h < 6; h++) for (let p = 0; p < 7; p++) for (let q = 0; q < p; q++) clauses.push([v(p, h) + 1, v(q, h) + 1]);
    expect(sat.solveCdcl(42, clauses, 10).status).toBe('unknown');
  });

  it('XOR backbone counts determined variables, not the rank', () => {
    // x0 + x1 = 1 fixes nothing; adding x0 = 1 fixes both.
    expect(sat.solveXorSat(3, [{ vars: [0, 1], rhs: 1 }]).frozen).toBe(0);
    expect(sat.solveXorSat(3, [{ vars: [0, 1], rhs: 1 }, { vars: [0], rhs: 1 }]).frozen).toBe(2);
  });

  it('backbone agrees with exhaustive search and needs few solver runs for loose formulas', () => {
    const r = rng(23), n = 10;
    let partly = 0;
    for (let i = 0; i < 200; i++) {
      const clauses = Array.from({ length: 10 + Math.floor(r() * 30) }, () => Array.from({ length: 3 }, () => Math.floor(r() * 2 * n)));
      const models = Array.from({ length: 1 << n }, (_, m) => m).filter((m) => clauses.every((c) => c.some((l) => ((m >> (l >> 1)) & 1) === ((l & 1) ^ 1))));
      if (models.length === 0) continue;
      const always = models.reduce((a, b) => a & b), ever = models.reduce((a, b) => a | b);
      const frozen = Array.from({ length: n }, (_, v) => ((always >> v) & 1) === ((ever >> v) & 1)).filter(Boolean).length;
      expect(sat.computeBackboneFraction(n, clauses, sat.solveCdcl(n, clauses).model!)).toBe(frozen / n);
      if (frozen > 0 && frozen < n) partly++;
    }
    expect(partly).toBeGreaterThan(20);
    let runs = 0;
    const count: typeof sat.solveCdcl = (...args) => { runs++; return sat.solveCdcl(...args); };
    const loose = Array.from({ length: 50 }, () => [0, 1, 2].map(() => Math.floor(r() * 100)));
    expect(sat.computeBackboneFraction(50, loose, sat.solveCdcl(50, loose).model!, count)).toBe(0);
    expect(runs).toBeLessThan(45); // 50, one per variable, without the use of the models found on the way
  });

  it('marks the right XOR thresholds', () => {
    const line = (k: 2 | 3 | 4) => sat.runPvsNPWitness({ ...sat.DEFAULT_SAT_PARAMS, k, mode: 'xorsat', alphaMin: 0.2, alphaMax: 1.4, numVars: 14, trialsPerAlpha: 6 }).charts[0].vLines![0].x;
    expect(line(2)).toBe(0.5);
    expect(line(3)).toBeCloseTo(0.918, 3);
    expect(line(4)).toBeCloseTo(0.977, 3);
  });
});

describe('SU(2) lattice', () => {
  it('Bessel ratio I2/I1', () => {
    expect(ym.besselRatio(1)).toBeCloseTo(0.135747669767 / 0.565159103992, 10);
    expect(ym.besselRatio(1e-3)).toBeCloseTo(2.5e-4, 8);
  });

  it('heat bath samples sqrt(1-x^2) exp(ax): the mean is I2(a)/I1(a)', () => {
    const r = ym.mulberry32(5);
    for (const a of [0.3, 1, 3, 10, 60]) {
      let sum = 0;
      const n = 200_000;
      for (let i = 0; i < n; i++) sum += ym.sampleCreutzX0(a, r);
      expect(Math.abs(sum / n - ym.besselRatio(a)), `a = ${a}`).toBeLessThan(0.004);
    }
  });

  it('two dimensions reproduce the exact plaquette at every coupling', () => {
    const res = ym.runYangMillsGap({ dim: 2, latticeL: 8, betaMin: 0.5, betaMax: 6, betaSteps: 6, thermSweeps: 30, measSweeps: 200, seed: 3 });
    for (const p of res.charts[0].series[0].points) expect(Math.abs(p.y - ym.besselRatio(p.x)), `beta = ${p.x}`).toBeLessThan(0.02);
  });

  it('the correlator keeps its true errors, also where they are larger than the value', () => {
    const params = { ...ym.DEFAULT_YANGMILLS_PARAMS, latticeL: 5 };
    const points = [1, 2, 3, 4, 5, 6].flatMap((seed) => ym.runYangMillsGap({ ...params, seed }).charts[1].series[0].points);
    const lost = points.filter((p) => p.yErr! > p.y);
    expect(lost.length, 'points lost in noise').toBeGreaterThan(0); // the chart and the CSV said 0.9 of the value for each
    expect(points.every((p) => Number.isFinite(p.yErr!))).toBe(true);
  }, 30_000);

  it('gives no verdict on strong coupling when no point is there', () => {
    const res = ym.runYangMillsGap({ ...ym.DEFAULT_YANGMILLS_PARAMS, latticeL: 3, betaMin: 2, betaMax: 3, betaSteps: 4, thermSweeps: 2, measSweeps: 6 });
    expect(res.invariants.some((i) => i.name.includes('Strong'))).toBe(false);
  });
});

describe('accuracy stated in the comments', () => {
  it('Riemann-Siegel theta', () => {
    // Im ln Gamma(1/4 + it/2) - (t/2) ln pi, from the Stirling series after 30 shifts of the argument
    const exact: [number, number][] = [[6, -3.527573970941372], [8, -3.4238346284788426], [10, -3.067074396289895], [14, -1.7829487004161475], [60, 37.30167302053297]];
    for (const [t, value] of exact) expect(Math.abs(zeta.riemannSiegelTheta(t) - value), `t = ${t}`).toBeLessThan(t < 10 ? 4e-9 : 1e-12);
  });
});

describe('Hodge numbers', () => {
  const binom = (n: bigint, k: bigint): bigint => { let r = 1n; for (let i = 1n; i <= k; i++) r = (r * (n - i + 1n)) / i; return r; };

  it('Euler number equals the Chern class formula, in exact integers', () => {
    for (const [dim, degs] of [[1, [3]], [2, [4]], [3, [5]], [4, [8]], [4, [6]], [1, [2, 2]], [3, [2, 4]], [2, [2, 2, 2]], [4, [8, 8, 8]], [3, [3, 3]]] as [number, number[]][]) {
      const N = BigInt(dim + degs.length + 1);
      let c = Array.from({ length: dim + 1 }, (_, i) => binom(N, BigInt(i)));
      for (const d of degs) {
        const next: bigint[] = [];
        for (let i = 0; i <= dim; i++) next[i] = c[i] - (i ? BigInt(d) * next[i - 1] : 0n);
        c = next;
      }
      const chi = c[dim] * degs.reduce((a, d) => a * BigInt(d), 1n);
      const h = hodge.hodgeCompleteIntersection(dim, degs);
      let sum = 0;
      h.forEach((r, p) => r.forEach((v, q) => { sum += (p + q) % 2 ? -v : v; expect(v).toBeGreaterThanOrEqual(0); }));
      expect(BigInt(sum), `${dim} ${degs}`).toBe(chi);
      expect(hodge.eulerFromChern(dim, degs)).toBe(Number(chi));
    }
  });

  it('period integral equals the beta function, also for the conic', () => {
    expect(hodge.integrateFermatPeriod(2)).toBeCloseTo(Math.PI / 2, 9);
    const res = hodge.runHodgeCycles({ ...hodge.DEFAULT_HODGE_PARAMS, dim: 1, degree: 2 });
    expect(res.hodgeDiamond!.fermatInfo!.periodIntegral!.re).toBeCloseTo(Math.PI / 2, 9);
    expect(hodge.integrateFermatPeriod(3)).toBeCloseTo(1.7666387502854499, 8);
    // Gamma(1/d)^2 / (d Gamma(2/d)); the ends of the interval weigh most for high degrees.
    for (const [d, exact] of [[4, 1.8540746773013723], [7, 1.9450873688128445], [8, 1.9569216439065897], [10, 1.9714639489050163]]) {
      expect(Math.abs(hodge.integrateFermatPeriod(d) - exact), `d = ${d}`).toBeLessThan(1e-12);
    }
  });

  it('refuses degrees it cannot use instead of showing another variety', () => {
    for (const ciDegrees of ['9', '0,3', '', 'x', '2,,3', '2,12']) {
      expect(() => hodge.runHodgeCycles({ ...hodge.DEFAULT_HODGE_PARAMS, mode: 'complete-intersection', ciDegrees })).toThrow(/degree/i);
    }
  });
});

describe('fluid solver', () => {
  it('mixed-radix FFT equals the direct sum', () => {
    const r = rng(3);
    for (const n of [16, 24, 32]) {
      const re = Float64Array.from({ length: n }, r), im = Float64Array.from({ length: n }, r);
      const a = re.slice(), b = im.slice();
      fluid.fft1d(a, b, n, false);
      for (let k = 0; k < n; k++) {
        let sr = 0, si = 0;
        for (let j = 0; j < n; j++) {
          const w = (-2 * Math.PI * j * k) / n;
          sr += re[j] * Math.cos(w) - im[j] * Math.sin(w);
          si += re[j] * Math.sin(w) + im[j] * Math.cos(w);
        }
        expect(a[k]).toBeCloseTo(sr, 10);
        expect(b[k]).toBeCloseTo(si, 10);
      }
      fluid.fft1d(a, b, n, true);
      re.forEach((v, i) => expect(a[i]).toBeCloseTo(v, 12));
    }
  });

  it('Taylor-Green early enstrophy follows the exact inviscid series 3/8 (1 + 5 t^2 / 48 ...) growth', () => {
    // Initial values for amplitude 1: E = 1/8, enstrophy = 3/8.
    const res = fluid.runVortexBlowup({ ...fluid.DEFAULT_VORTEX_PARAMS, gridN: 16, viscosity: 0, tEnd: 0.3 });
    const [E, O] = res.charts[0].series.map((s) => s.points);
    expect(E[0].y).toBeCloseTo(0.125, 12);
    expect(O[0].y).toBeCloseTo(0.375, 12);
    expect(E.at(-1)!.y).toBeCloseTo(0.125, 7);
    const t = O.at(-1)!.x;
    expect((O.at(-1)!.y / 0.375 - 1) / (t * t)).toBeCloseTo(5 / 48, 2);
  });

  it('agrees with a separate solver in velocity form (fixed steps, other code) at t = 2.5 on 16³', () => {
    const reference = [
      ['taylor-green', 0, 0.125, 0.68855, 2.16], ['taylor-green', 0.1, 0.02578, 0.08393, 0.737],
      ['anti-parallel', 0, 0.00179, 0.02172, 1.442], ['dipole', 0, 1.50312, 1.68722, 4.1009], ['dipole', 0.1, 0.90915, 0.91193, 2.0262],
    ] as const;
    for (const [preset, viscosity, E, Omega, peak] of reference) {
      const { charts } = fluid.runVortexBlowup({ ...fluid.DEFAULT_VORTEX_PARAMS, preset, viscosity, tEnd: 2.5 });
      const last = [charts[0].series[0], charts[0].series[1], charts[1].series[0]].map((s) => s.points[s.points.length - 1].y);
      [E, Omega, peak].forEach((v, i) => expect(Math.abs(last[i] - v), `${preset} ${viscosity} ${i}`).toBeLessThan(i < 2 ? 2e-5 : 2e-4));
    }
  }, 60_000);

  it('reaches the requested time for strong flows too', () => {
    const res = fluid.runVortexBlowup({ gridN: 16, viscosity: 0.05, amplitude: 4, tEnd: 1, cfl: 0.45, preset: 'dipole' });
    expect(Number(res.summary['Final Time t'])).toBeCloseTo(1, 3);
  }, 60_000);
});
