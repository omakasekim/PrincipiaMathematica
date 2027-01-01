import type { HodgeDiamondData, LabResult, ProgressCallback } from './types';

export type HodgePreset = 'hypersurface' | 'complete-intersection' | 'product';

export interface HodgeParams {
  mode: HodgePreset;
  dim: number;      // complex dimension n of hypersurface X_d in CP^{n+1}
  degree: number;   // degree d
  ciDegrees: string; // e.g. "2,3" for complete intersection in CP^{n+r}
  prodD1: number;   // degree of first curve/surface in product
  prodD2: number;   // degree of second curve/surface in product
  prodDim1: number; // dimension of X1
  prodDim2: number; // dimension of X2
}

export const DEFAULT_HODGE_PARAMS: HodgeParams = {
  mode: 'hypersurface',
  dim: 2,
  degree: 4, // Quartic K3 surface
  ciDegrees: '2,3',
  prodD1: 3,
  prodD2: 3,
  prodDim1: 1,
  prodDim2: 1,
};

// Truncated polynomial operations in one variable up to degree maxDeg
function polyMul(a: number[], b: number[], maxDeg: number): number[] {
  const out = new Array<number>(maxDeg + 1).fill(0);
  for (let i = 0; i < a.length && i <= maxDeg; i++) {
    if (a[i] === 0) continue;
    for (let j = 0; j < b.length && i + j <= maxDeg; j++) {
      out[i + j] += a[i] * b[j];
    }
  }
  return out;
}

// Hodge numbers of a smooth complete intersection X of degrees d_1, ..., d_r in CP^{n+r}.
//
// Hirzebruch's generating function gives chi_y(X) = sum_p chi^p y^p with chi^p = sum_q (-1)^q h^{p,q}:
//   chi_y(X) = [t^{n+r}] 1/((1-t)(1+yt)) * prod_i ((1+yt)^{d_i} - (1-t)^{d_i}) / ((1+yt)^{d_i} + y(1-t)^{d_i}).
// By the Lefschetz hyperplane theorem h^{p,q} = delta_{pq} for p + q != n, so chi^p fixes h^{p,n-p}:
//   2p != n: h^{p,n-p} = (-1)^{n-p} (chi^p - (-1)^p),    2p = n: h^{p,p} = (-1)^p chi^p.
// Example: the cubic surface has chi_y = 1 - 7y + y^2, so h^{1,1} = 7 (CP^2 blown up in 6 points).

// Bivariate polynomial P(t, y) represented as array of t-coefficients, each an array of y-coefficients.
function bivarMul(A: number[][], B: number[][], maxT: number, maxY: number): number[][] {
  const out: number[][] = Array.from({ length: maxT + 1 }, () => new Array<number>(maxY + 1).fill(0));
  for (let i = 0; i <= maxT && i < A.length; i++) {
    for (let j = 0; j + i <= maxT && j < B.length; j++) {
      const prod = polyMul(A[i], B[j], maxY);
      for (let k = 0; k <= maxY; k++) out[i + j][k] += prod[k];
    }
  }
  return out;
}

// Invert bivariate power series D(t, y) where D[0] = [1, 0, ...] (constant term in t is 1)
function bivarInv(D: number[][], maxT: number, maxY: number): number[][] {
  const inv: number[][] = Array.from({ length: maxT + 1 }, () => new Array<number>(maxY + 1).fill(0));
  inv[0][0] = 1;
  for (let k = 1; k <= maxT; k++) {
    const acc = new Array<number>(maxY + 1).fill(0);
    for (let i = 1; i <= k && i < D.length; i++) {
      const prod = polyMul(D[i], inv[k - i], maxY);
      for (let j = 0; j <= maxY; j++) acc[j] -= prod[j];
    }
    inv[k] = acc;
  }
  return inv;
}

// Exact binomial coefficient C(n, k)
function binom(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= Math.min(k, n - k); i++) r = (r * (n - i + 1)) / i;
  return Math.round(r);
}

// Divide polynomial P(y) by (1 + y) exactly
function divByOnePlusY(p: number[]): number[] {
  const out = new Array<number>(p.length).fill(0);
  let carry = 0;
  for (let i = 0; i < p.length; i++) {
    out[i] = p[i] - carry;
    carry = out[i];
  }
  return out;
}

export function hodgeCompleteIntersection(dim: number, degrees: number[]): number[][] {
  const r = degrees.length;
  const N = dim + r; // ambient CP^N
  const maxT = N;
  const maxY = dim + 2;

  // Start with 1 / ((1 - t)(1 + y*t)) = sum_{k=0}^N (sum_{j=0}^k (-y)^j) t^k
  let series: number[][] = Array.from({ length: maxT + 1 }, (_, k) => {
    const py = new Array<number>(maxY + 1).fill(0);
    for (let j = 0; j <= Math.min(k, maxY); j++) py[j] = j % 2 === 0 ? 1 : -1;
    return py;
  });

  for (const d of degrees) {
    // Num(t, y) = ((1 + y*t)^d - (1 - t)^d) / (1 + y)
    // Den(t, y) = ((1 + y*t)^d + y*(1 - t)^d) / (1 + y)
    const num: number[][] = Array.from({ length: maxT + 1 }, () => new Array<number>(maxY + 1).fill(0));
    const den: number[][] = Array.from({ length: maxT + 1 }, () => new Array<number>(maxY + 1).fill(0));

    for (let k = 0; k <= Math.min(d, maxT); k++) {
      const c = binom(d, k);
      const rawNum = new Array<number>(maxY + 2).fill(0);
      const rawDen = new Array<number>(maxY + 2).fill(0);
      if (k <= maxY + 1) {
        rawNum[k] += c;
        rawDen[k] += c;
      }
      const sgn = k % 2 === 0 ? 1 : -1;
      rawNum[0] -= c * sgn;
      rawDen[1] += c * sgn;
      num[k] = divByOnePlusY(rawNum).slice(0, maxY + 1);
      den[k] = divByOnePlusY(rawDen).slice(0, maxY + 1);
    }

    const ratio = bivarMul(num, bivarInv(den, maxT, maxY), maxT, maxY);
    series = bivarMul(series, ratio, maxT, maxY);
  }

  const chiY = series[N]; // chi^p = chiY[p]
  const h: number[][] = Array.from({ length: dim + 1 }, () => new Array<number>(dim + 1).fill(0));

  // Off-middle cohomology by Lefschetz hyperplane theorem
  for (let p = 0; p <= dim; p++) {
    for (let q = 0; q <= dim; q++) {
      if (p + q !== dim) h[p][q] = p === q ? 1 : 0;
    }
  }
  // Middle cohomology p + q = dim from chi^p = sum_q (-1)^q h^{p,q}
  for (let p = 0; p <= dim; p++) {
    const q = dim - p;
    const chiP = Math.round(chiY[p] ?? 0);
    if (2 * p === dim) {
      h[p][p] = (p % 2 === 0 ? 1 : -1) * chiP;
    } else {
      const other = p % 2 === 0 ? 1 : -1; // from h^{p,p} = 1
      h[p][q] = (q % 2 === 0 ? 1 : -1) * (chiP - other);
    }
  }
  return h;
}

/** Euler number from the total Chern class: d_1...d_r times the h^n coefficient of (1+h)^{n+r+1} / prod(1 + d_i h). */
export function eulerFromChern(dim: number, degrees: number[]): number {
  let c = Array.from({ length: dim + 1 }, (_, i) => binom(dim + degrees.length + 1, i));
  for (const d of degrees) {
    const next: number[] = [];
    for (let i = 0; i <= dim; i++) next[i] = c[i] - (i > 0 ? d * next[i - 1] : 0);
    c = next;
  }
  return degrees.reduce((a, d) => a * d, c[dim]);
}

export function kunnethProduct(h1: number[][], h2: number[][]): number[][] {
  const n1 = h1.length - 1;
  const n2 = h2.length - 1;
  const n = n1 + n2;
  const h: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let p1 = 0; p1 <= n1; p1++) {
    for (let q1 = 0; q1 <= n1; q1++) {
      const v1 = h1[p1][q1];
      if (v1 === 0) continue;
      for (let p2 = 0; p2 <= n2; p2++) {
        for (let q2 = 0; q2 <= n2; q2++) {
          h[p1 + p2][q1 + q2] += v1 * h2[p2][q2];
        }
      }
    }
  }
  return h;
}

// Shioda's Hodge-type character tuples for Fermat hypersurface X_d^n: x_0^d + ... + x_{n+1}^d = 0 (even n = 2k)
// Tuples a = (a_0,...,a_{n+1}) in {1..d-1}^{n+2} with sum a_i = 0 (mod d) such that
// for every t coprime to d, sum_{i} <t*a_i mod d> = d*(k + 1).
function gcd(a: number, b: number): number {
  let x = Math.abs(a), y = Math.abs(b);
  while (y) { const t = x % y; x = y; y = t; }
  return x;
}

export function fermatHodgeAnalysis(dim: number, d: number): { totalHodgeTuples: number; linearCycleRank: number } {
  if (dim % 2 !== 0 || dim > 4 || d > 8) {
    return { totalHodgeTuples: 0, linearCycleRank: 0 };
  }
  const m = dim + 2;
  const k = dim / 2;
  const target = d * (k + 1);
  const units: number[] = [];
  for (let t = 1; t < d; t++) if (gcd(t, d) === 1) units.push(t);

  let total = 0;
  let decomposableLinear = 0;
  const tuple = new Array<number>(m).fill(1);

  const dfs = (idx: number, sumMod: number) => {
    if (idx === m - 1) {
      const last = (d - sumMod) % d;
      if (last === 0) return;
      tuple[idx] = last;
      for (const t of units) {
        let s = 0;
        for (let i = 0; i < m; i++) {
          let v = (t * tuple[i]) % d;
          if (v === 0) v = d;
          s += v;
        }
        if (s !== target) return;
      }
      total++;
      // Check if tuple decomposes into complementary pairs {a, d - a} (linear subspace cycles)
      const counts = new Array<number>(d).fill(0);
      for (let i = 0; i < m; i++) counts[tuple[i]]++;
      let isPaired = true;
      for (let a = 1; a < d; a++) {
        if (counts[a] !== counts[d - a]) { isPaired = false; break; }
      }
      if (d % 2 === 0 && counts[d / 2] % 2 !== 0) isPaired = false;
      if (isPaired) decomposableLinear++;
      return;
    }
    for (let v = 1; v < d; v++) {
      tuple[idx] = v;
      dfs(idx + 1, (sumMod + v) % d);
    }
  };
  dfs(0, 0);
  return { totalHodgeTuples: total, linearCycleRank: decomposableLinear };
}

// Tanh-Sinh (double-exponential) quadrature for Fermat curve period:
// I(d, a, b) = int_0^1 x^a / (1 - x^d)^(b/d) dx = (1/d) * int_0^1 u^((a+1)/d - 1) * (1 - u)^(-b/d) du
// Handles the algebraic endpoint singularities to ~1e-13 for d <= 10: the nodes reach u = 1e-133, because
// the part below u contributes u^(1/d).
export function integrateFermatPeriod(d: number, a = 0, b = d - 1): number {
  const alpha = (a + 1) / d - 1;
  const beta = -b / d;
  const h = 0.08;
  let sum = 0;
  for (let k = -66; k <= 66; k++) {
    const t = k * h;
    const sh = Math.sinh(t);
    const ch = Math.cosh(t);
    const arg = (Math.PI / 2) * sh;
    const exp2 = Math.exp(-2 * Math.abs(arg));
    const u = arg >= 0 ? 1 / (1 + exp2) : exp2 / (1 + exp2);
    const oneMinusU = arg >= 0 ? exp2 / (1 + exp2) : 1 / (1 + exp2);
    const duDt = ((Math.PI / 2) * ch * 2 * exp2) / ((1 + exp2) * (1 + exp2));
    if (u <= 0 || oneMinusU <= 0 || duDt === 0) continue;
    sum += Math.pow(u, alpha) * Math.pow(oneMinusU, beta) * duDt;
  }
  return (h / d) * sum;
}

export function runHodgeCycles(params: HodgeParams, onProgress?: ProgressCallback): LabResult {
  const t0 = performance.now();
  onProgress?.(0.2, 'Computing exact Hirzebruch χ_y generating function');

  let h: number[][];
  let varietyLabel: string;
  let chernEuler: number;
  let fermatInfo: HodgeDiamondData['fermatInfo'];

  if (params.mode === 'hypersurface') {
    const dim = Math.max(1, Math.min(4, params.dim));
    const d = Math.max(1, Math.min(10, params.degree));
    h = hodgeCompleteIntersection(dim, [d]);
    chernEuler = eulerFromChern(dim, [d]);
    varietyLabel = `Smooth hypersurface X_${d} ⊂ ℂℙ^${dim + 1} (dim = ${dim})`;
    const fa = fermatHodgeAnalysis(dim, d);
    const periodVal = integrateFermatPeriod(d, 0, d - 1);
    fermatInfo = {
      degree: d,
      ambientDim: dim + 1,
      totalHodgeTuples: fa.totalHodgeTuples,
      linearCycleRank: fa.linearCycleRank,
      periodIntegral: { re: periodVal, im: 0, label: `∫₀¹ dx / (1 − x^${d})^(${d - 1}/${d})` },
    };
  } else if (params.mode === 'complete-intersection') {
    const parts = params.ciDegrees.split(',').map((s) => s.trim());
    if (parts.length > 6 || !parts.every((s) => /^[1-8]$/.test(s))) {
      throw new Error('Give one to six degrees from 1 to 8, separated by commas, for example 2,3');
    }
    const validDegs = parts.map(Number);
    const dim = Math.max(1, Math.min(4, params.dim));
    h = hodgeCompleteIntersection(dim, validDegs);
    chernEuler = eulerFromChern(dim, validDegs);
    varietyLabel = `Complete intersection X_{(${validDegs.join(',')})} ⊂ ℂℙ^${dim + validDegs.length}`;
  } else {
    const n1 = Math.max(1, Math.min(2, params.prodDim1)), n2 = Math.max(1, Math.min(2, params.prodDim2));
    const d1 = Math.max(2, Math.min(6, params.prodD1)), d2 = Math.max(2, Math.min(6, params.prodD2));
    h = kunnethProduct(hodgeCompleteIntersection(n1, [d1]), hodgeCompleteIntersection(n2, [d2]));
    chernEuler = eulerFromChern(n1, [d1]) * eulerFromChern(n2, [d2]);
    varietyLabel = `Künneth product X_${d1}^(${n1}) × X_${d2}^(${n2})`;
  }

  const dim = h.length - 1;
  const betti = new Array<number>(2 * dim + 1).fill(0);
  for (let p = 0; p <= dim; p++) {
    for (let q = 0; q <= dim; q++) betti[p + q] += h[p][q];
  }
  let euler = 0;
  for (let k = 0; k <= 2 * dim; k++) euler += (k % 2 === 0 ? 1 : -1) * betti[k];

  // Check Hodge symmetry h^{p,q} = h^{q,p} and Serre duality h^{p,q} = h^{n-p,n-q}
  let symOk = true;
  let serreOk = true;
  for (let p = 0; p <= dim; p++) {
    for (let q = 0; q <= dim; q++) {
      if (h[p][q] !== h[q][p]) symOk = false;
      if (h[p][q] !== h[dim - p][dim - q]) serreOk = false;
    }
  }
  const hkk = dim % 2 === 0 ? h[dim / 2][dim / 2] : 0;

  onProgress?.(0.9, 'Assembling Hodge diamond & Betti spectrum');

  const bettiPts = betti.map((b, k) => ({ x: k, y: b }));

  return {
    labId: 'HodgeCycles',
    summary: {
      'Variety': varietyLabel,
      'Complex Dim n': dim,
      'Euler Char χ(X)': euler,
      'Middle h^{k,k}': dim % 2 === 0 ? hkk : 'N/A (odd n)',
      'Sum of Betti Σb_k': betti.reduce((a, b) => a + b, 0),
      ...(fermatInfo && fermatInfo.totalHodgeTuples > 0
        ? {
            'Fermat Primitive Hodge Tuples': fermatInfo.totalHodgeTuples,
            '… of These from Linear Subspaces': fermatInfo.linearCycleRank,
          }
        : {}),
    },
    invariants: [
      {
        name: 'Hodge Symmetry h^{p,q} = h^{q,p}',
        value: symOk ? 'Exact' : 'Failed',
        target: 'Exact',
        passed: symOk,
      },
      {
        name: 'Serre Duality h^{p,q} = h^{n-p,n-q}',
        value: serreOk ? 'Exact' : 'Failed',
        target: 'Exact',
        passed: serreOk,
      },
      {
        name: 'Euler Number = Chern Class Formula',
        value: `${euler} = ${chernEuler}`,
        target: 'equal',
        passed: euler === chernEuler,
      },
      {
        name: 'Poincaré Duality b_k = b_{2n-k}',
        value: betti.every((b, k) => b === betti[2 * dim - k]) ? 'Exact' : 'Failed',
        target: 'Exact',
        passed: betti.every((b, k) => b === betti[2 * dim - k]),
      },
    ],
    charts: [
      {
        id: 'betti-numbers',
        title: 'Betti Number Profile b_k(X)',
        xLabel: 'Cohomological Degree k',
        yLabel: 'Betti Number b_k',
        series: [{ name: 'b_k(X)', color: '#38bdf8', mode: 'bar', points: bettiPts }],
      },
    ],
    hodgeDiamond: {
      dim,
      h,
      betti,
      euler,
      hkk,
      fermatInfo,
    },
    notes: [
      'Hodge numbers computed via Hirzebruch χ_y-genus generating-function power series and Lefschetz hyperplane theorem (with Künneth product formula for products).',
      fermatInfo?.periodIntegral
        ? `Period integral of the Fermat curve of the same degree: ${fermatInfo.periodIntegral.label} ≈ ${fermatInfo.periodIntegral.re.toFixed(10)} (tanh–sinh quadrature).`
        : 'Every non-trivial algebraic cycle of codimension k defines a rational Hodge class in H^{k,k}(X, ℂ) ∩ H^{2k}(X, ℚ).',
    ],
    elapsedMs: performance.now() - t0,
  };
}
