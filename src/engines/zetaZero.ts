import type { LabResult, ProgressCallback } from './types';

export interface ZetaParams {
  tMin: number;
  tMax: number;
  samples: number;
  gueCount: number;
}

export const DEFAULT_ZETA_PARAMS: ZetaParams = {
  tMin: 10,
  tMax: 75,
  samples: 900,
  gueCount: 80,
};

// Riemann-Siegel theta function via Stirling asymptotic series (error below 4e-9 for t >= 6, below 1e-12 for t >= 10)
export function riemannSiegelTheta(t: number): number {
  if (t <= 0) return 0;
  const t2 = t * t;
  const term =
    (t / 2) * Math.log(t / (2 * Math.PI)) -
    t / 2 -
    Math.PI / 8 +
    1 / (48 * t) +
    7 / (5760 * t * t2) +
    31 / (80640 * t * t2 * t2) +
    127 / (430080 * t * t2 * t2 * t2) +
    511 / (1216512 * t * t2 * t2 * t2 * t2);
  return term;
}

// Complex multiplication helper
function cMul(ar: number, ai: number, br: number, bi: number): [number, number] {
  return [ar * br - ai * bi, ar * bi + ai * br];
}

// Bernoulli numbers B_2, B_4, ..., B_24.
const BERNOULLI = [
  1 / 6, -1 / 30, 1 / 42, -1 / 30, 5 / 66, -691 / 2730, 7 / 6, -3617 / 510, 43867 / 798, -174611 / 330, 854513 / 138, -236364091 / 2730,
];

/**
 * zeta(sigma + i t) by Euler-Maclaurin summation, s != 1. The number of terms grows with t, so the
 * truncation error stays below double precision rounding for the heights used here (t < 1000).
 */
export function zetaAt(sigma: number, t: number): { re: number; im: number } {
  const N = Math.max(20, Math.ceil(Math.abs(t) / 2) + 15);
  let sr = 0, si = 0;
  for (let n = 1; n < N; n++) {
    const r = Math.pow(n, -sigma);
    const ang = -t * Math.log(n);
    sr += r * Math.cos(ang);
    si += r * Math.sin(ang);
  }
  // N^{-s}, then N^{1-s}/(s-1) + N^{-s}/2
  const mag = Math.pow(N, -sigma);
  const ang = -t * Math.log(N);
  const nr = mag * Math.cos(ang), ni = mag * Math.sin(ang);
  const dr = sigma - 1;
  const d2 = dr * dr + t * t;
  sr += (N * (nr * dr + ni * t)) / d2 + 0.5 * nr;
  si += (N * (ni * dr - nr * t)) / d2 + 0.5 * ni;

  // sum_k B_{2k}/(2k)! * s(s+1)...(s+2k-2) * N^{-(s+2k-1)}
  let [pR, pI] = cMul(nr / N, ni / N, sigma, t);
  let fact = 2;
  for (let k = 1; k <= BERNOULLI.length; k++) {
    if (k > 1) {
      [pR, pI] = cMul(pR, pI, sigma + 2 * k - 3, t);
      [pR, pI] = cMul(pR, pI, sigma + 2 * k - 2, t);
      pR /= N * N;
      pI /= N * N;
      fact *= (2 * k - 1) * (2 * k);
    }
    sr += (BERNOULLI[k - 1] / fact) * pR;
    si += (BERNOULLI[k - 1] / fact) * pI;
  }
  return { re: sr, im: si };
}

// Hardy's real-valued function Z(t) = exp(i * theta(t)) * zeta(1/2 + i*t)
export function hardyZ(t: number): number {
  const z = zetaAt(0.5, t);
  const th = riemannSiegelTheta(t);
  return z.re * Math.cos(th) - z.im * Math.sin(th);
}

/** C0(p) = cos(2 pi (p^2 - p - 1/16)) / cos(2 pi p); the quotient tends to 1/2 at p = 1/4 and 3/4. */
function siegelC0(p: number): number {
  const d = Math.cos(2 * Math.PI * p);
  if (Math.abs(d) > 1e-3) return Math.cos(2 * Math.PI * (p * p - p - 1 / 16)) / d;
  // C0 is entire: near a removable point take the mean over a small circle around it.
  let sum = 0;
  const M = 16, r = 0.05;
  for (let j = 0; j < M; j++) {
    const a = (2 * Math.PI * (j + 0.5)) / M;
    const x = p + r * Math.cos(a), y = r * Math.sin(a);
    // cos(A + iB) = cos A cosh B - i sin A sinh B
    const A = 2 * Math.PI * (x * x - y * y - x - 1 / 16), B = 2 * Math.PI * (2 * x * y - y);
    const C = 2 * Math.PI * x, D = 2 * Math.PI * y;
    const ar = Math.cos(A) * Math.cosh(B), ai = -Math.sin(A) * Math.sinh(B);
    const br = Math.cos(C) * Math.cosh(D), bi = -Math.sin(C) * Math.sinh(D);
    sum += (ar * br + ai * bi) / (br * br + bi * bi);
  }
  return sum / M;
}

/** Riemann-Siegel formula with the remainder terms C0 and C1, for comparison with the exact value. */
export function riemannSiegelZ(t: number): number {
  const th = riemannSiegelTheta(t);
  const tau = t / (2 * Math.PI);
  const N = Math.floor(Math.sqrt(tau));
  const p = Math.sqrt(tau) - N;
  let main = 0;
  for (let n = 1; n <= N; n++) main += Math.cos(th - t * Math.log(n)) / Math.sqrt(n);
  // C1(p) = -(third derivative of C0)(p) / (96 pi^2), by central differences
  const h = 1e-2;
  const d3 = (siegelC0(p + 2 * h) - 2 * siegelC0(p + h) + 2 * siegelC0(p - h) - siegelC0(p - 2 * h)) / (2 * h * h * h);
  const c1 = -d3 / (96 * Math.PI * Math.PI);
  return 2 * main + (N % 2 === 1 ? 1 : -1) * Math.pow(tau, -0.25) * (siegelC0(p) + c1 / Math.sqrt(tau));
}

/**
 * Number of zeros with 0 < Im(rho) < T, from the argument principle:
 * N(T) = theta(T)/pi + 1 + arg zeta(1/2 + iT)/pi, with the argument followed from Re(s) = 2.
 */
export function countZerosBelow(T: number): number {
  let sigma = 2;
  let z = zetaAt(sigma, T);
  let arg = Math.atan2(z.im, z.re);
  let step = 1 / 16;
  while (sigma > 0.5) {
    const next = Math.max(0.5, sigma - step);
    const w = zetaAt(next, T);
    const turn = Math.atan2(w.im * z.re - w.re * z.im, w.re * z.re + w.im * z.im);
    if (Math.abs(turn) > 0.5 && step > 1e-9) {
      step /= 2;
      continue;
    }
    arg += turn;
    sigma = next;
    z = w;
  }
  return Math.round(riemannSiegelTheta(T) / Math.PI + 1 + arg / Math.PI) + 0; // no negative zero
}

/** Zeros of Z in [a, b]. The scan is refined until it finds as many as the argument principle counts. */
export function findZeros(a: number, b: number, samples: number): { zeros: number[]; expected: number; firstIndex: number } {
  const below = countZerosBelow(a);
  const expected = countZerosBelow(b) - below;
  let zeros: number[] = [];
  for (let n = samples, round = 0; round < 6; n *= 2, round++) {
    zeros = [];
    let prevT = a, prevZ = hardyZ(a);
    for (let i = 1; i <= n; i++) {
      const t = a + (i * (b - a)) / n;
      const z = hardyZ(t);
      if (prevZ > 0 !== z > 0) zeros.push(refineRoot(hardyZ, prevT, t));
      prevT = t;
      prevZ = z;
    }
    if (zeros.length >= expected) break;
  }
  return { zeros, expected, firstIndex: below + 1 };
}

// Root refinement by bisection of a bracket
function refineRoot(f: (x: number) => number, a: number, b: number): number {
  let lo = a, hi = b;
  let flo = f(lo);
  for (let i = 0; i < 48; i++) {
    const mid = 0.5 * (lo + hi);
    if (hi - lo < 1e-11) return mid;
    const fmid = f(mid);
    if (fmid === 0) return mid;
    if ((flo > 0 && fmid > 0) || (flo < 0 && fmid < 0)) {
      lo = mid;
      flo = fmid;
    } else {
      hi = mid;
    }
  }
  return 0.5 * (lo + hi);
}

// Solve theta(g_n) = n * pi for Gram point g_n
export function findGramPoint(n: number): number {
  let lo = 9.6, hi = Math.max(25, 2 * Math.PI * (n + 5));
  while (riemannSiegelTheta(hi) < n * Math.PI) hi *= 1.5;
  return refineRoot((t) => riemannSiegelTheta(t) - n * Math.PI, lo, hi);
}

// Riemann-von Mangoldt smooth zero-counting function N_smooth(T) = theta(T)/pi + 1
export function smoothZeroCount(T: number): number {
  return riemannSiegelTheta(T) / Math.PI + 1;
}

export function runZetaZero(params: ZetaParams, onProgress?: ProgressCallback): LabResult {
  const t0 = performance.now();
  const tMin = Math.max(6, params.tMin);
  const tMax = Math.max(tMin + 5, params.tMax);
  const samples = Math.max(200, Math.min(3000, params.samples));

  const curvePts: { x: number; y: number }[] = [];
  const dt = (tMax - tMin) / samples;
  let rsError = 0;
  for (let i = 0; i <= samples; i++) {
    const t = tMin + i * dt;
    const y = hardyZ(t);
    curvePts.push({ x: t, y });
    if (t >= 2 * Math.PI) rsError = Math.max(rsError, Math.abs(riemannSiegelZ(t) - y));
    if (i % 150 === 0) onProgress?.(0.3 * (i / samples), `Evaluating Z(t) at t=${t.toFixed(1)}`);
  }
  const { zeros, expected: expectedCount, firstIndex } = findZeros(tMin, tMax, samples);
  onProgress?.(0.6, `Found ${zeros.length} of ${expectedCount} zeros`);

  // Gram points inside [tMin, tMax]
  const nStart = Math.max(0, Math.ceil(riemannSiegelTheta(tMin) / Math.PI));
  const nEnd = Math.floor(riemannSiegelTheta(tMax) / Math.PI);
  const gramPoints: { n: number; g: number; z: number; good: boolean }[] = [];
  let gramViolations = 0;
  for (let n = nStart; n <= nEnd; n++) {
    const g = findGramPoint(n);
    if (g >= tMin && g <= tMax) {
      const zv = hardyZ(g);
      const good = ((n % 2 === 0 ? 1 : -1) * zv) > 0;
      if (!good) gramViolations++;
      gramPoints.push({ n, g, z: zv, good });
    }
  }

  // Further zeros above the window for the spacing histogram
  const spacingZeros = zeros.slice();
  let spacingComplete = zeros.length === expectedCount;
  for (let cur = tMax; spacingZeros.length < params.gueCount && cur < 900; cur += 20) {
    const more = findZeros(cur, cur + 20, 200);
    spacingComplete &&= more.zeros.length === more.expected;
    spacingZeros.push(...more.zeros);
  }
  if (spacingZeros.length > params.gueCount && zeros.length < params.gueCount) spacingZeros.length = params.gueCount;
  onProgress?.(0.85, 'Computing GUE spacing & pair correlation');

  // Unfolded spacings: the smooth count theta(t)/pi grows by one per zero on average
  const spacings: number[] = [];
  for (let i = 0; i + 1 < spacingZeros.length; i++) {
    spacings.push((riemannSiegelTheta(spacingZeros[i + 1]) - riemannSiegelTheta(spacingZeros[i])) / Math.PI);
  }

  const bins = 16;
  const maxS = 3.2;
  const binW = maxS / bins;
  const counts = new Array<number>(bins).fill(0);
  for (const s of spacings) {
    const b = Math.floor(s / binW);
    if (b < bins) counts[b]++;
  }
  const histPts = counts.map((c, i) => ({
    x: (i + 0.5) * binW,
    y: spacings.length > 0 ? c / (spacings.length * binW) : 0,
  }));

  // GUE Wigner surmise: p_GUE(s) = (32 / pi^2) s^2 exp(-4 s^2 / pi)
  const guePts: { x: number; y: number }[] = [];
  const poissonPts: { x: number; y: number }[] = [];
  for (let i = 0; i <= 64; i++) {
    const s = (i / 64) * maxS;
    guePts.push({ x: s, y: (32 / (Math.PI * Math.PI)) * s * s * Math.exp((-4 * s * s) / Math.PI) });
    poissonPts.push({ x: s, y: Math.exp(-s) });
  }

  // Largest distance between the empirical distribution and each model (Kolmogorov-Smirnov)
  const sorted = [...spacings].sort((a, b) => a - b);
  const distance = (cdf: (s: number) => number) =>
    sorted.reduce((d, s, i) => Math.max(d, Math.abs(cdf(s) - i / sorted.length), Math.abs(cdf(s) - (i + 1) / sorted.length)), 0);
  const gueCdf = (s: number) => {
    const n = 200;
    let sum = 0; // midpoint rule on the surmise density
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) * s) / n;
      sum += (32 / (Math.PI * Math.PI)) * x * x * Math.exp((-4 * x * x) / Math.PI);
    }
    return (sum * s) / n;
  };
  const dGue = distance(gueCdf);
  const dPoisson = distance((s) => 1 - Math.exp(-s));

  // Verify first known zero gamma_1 = 14.1347251417... if in range
  const firstKnownZero = 14.134725141734694;
  const nearFirst = zeros.find((z) => Math.abs(z - firstKnownZero) < 0.05);
  const firstErr = nearFirst !== undefined ? Math.abs(nearFirst - firstKnownZero) : Math.abs(hardyZ(firstKnownZero));

  return {
    labId: 'ZetaZero',
    summary: {
      'Height Range': `[${tMin}, ${tMax}]`,
      'Zeros Detected': zeros.length,
      'Zeros Counted by N(T)': expectedCount,
      'Riemann–Siegel Error (max)': rsError.toExponential(1),
      'Gram Points': gramPoints.length,
      'Gram Violations': gramViolations,
      'Mean Norm. Spacing': spacings.length ? (spacings.reduce((a, b) => a + b, 0) / spacings.length).toFixed(3) : '—',
    },
    invariants: [
      {
        name: 'Every Zero on the Line: sign changes = N(T₂) − N(T₁)',
        value: `${zeros.length} = ${expectedCount}`,
        target: 'equal (argument principle)',
        passed: zeros.length === expectedCount,
      },
      {
        name: nearFirst !== undefined ? 'First Zero |γ₁ − 14.134725142|' : 'Evaluator Check |Z(γ₁)|',
        value: firstErr.toExponential(2),
        target: '< 1e-8',
        passed: firstErr < 1e-8,
      },
      {
        name: 'Spacings Closer to GUE than to Poisson',
        value: `distance ${dGue.toFixed(3)} vs ${dPoisson.toFixed(3)}`,
        target: 'GUE < Poisson',
        passed: spacingComplete && spacings.length > 0 && dGue < dPoisson,
      },
    ],
    charts: [
      {
        id: 'hardy-z',
        title: 'Hardy Z(t) along the Critical Line Re(s) = 1/2',
        xLabel: 'Height t',
        yLabel: 'Z(t)',
        series: [
          { name: 'Z(t)', color: '#38bdf8', mode: 'line', points: curvePts },
          { name: 'Zeros γ_k', color: '#4ade80', mode: 'scatter', points: zeros.map((x) => ({ x, y: 0 })) },
          {
            name: 'Gram Points g_n',
            color: '#facc15',
            mode: 'scatter',
            points: gramPoints.map((gp) => ({ x: gp.g, y: gp.z })),
          },
        ],
      },
      {
        id: 'gue-spacing',
        title: `Normalized Zero Spacings (${spacings.length} gaps) vs. GUE Wigner Surmise`,
        xLabel: 'Normalized Spacing s',
        yLabel: 'Probability Density p(s)',
        series: [
          { name: 'Empirical Spacings', color: '#38bdf8', mode: 'bar', points: histPts },
          { name: 'GUE Wigner Surmise', color: '#f43f5e', mode: 'line', points: guePts },
          { name: 'Poisson e^(-s)', color: '#94a3b8', mode: 'dashed', points: poissonPts },
        ],
      },
    ],
    table: {
      title: 'Refined Non-Trivial Zeros γ_k (First 12 in Window)',
      columns: ['Index', 'Zero γ_k', '|Z(γ_k)|', 'θ(γ_k)/π'],
      rows: zeros.slice(0, 12).map((z, i) => [
        firstIndex + i,
        z.toFixed(9),
        Math.abs(hardyZ(z)).toExponential(2),
        (riemannSiegelTheta(z) / Math.PI).toFixed(4),
      ]),
    },
    notes: [
      'Z(t) is evaluated by Euler–Maclaurin summation; the Riemann–Siegel formula with C₀ and C₁ is computed next to it and its largest deviation is shown. Zeros are refined by bisection.',
      'N(T) is counted with the argument principle, following arg ζ from Re(s) = 2 to 1/2. Double precision, no interval arithmetic: a numerical check, not a proof.',
      'Low zeros are few and more regular than the limit law. The GUE statistics (Montgomery–Odlyzko) are a conjecture supported by computation.',
    ],
    elapsedMs: performance.now() - t0,
  };
}
