import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { EqParamSpec, EquationEntry } from '../data/equationAtlas';
import { countZerosBelow, hardyZ, riemannSiegelZ, zetaAt } from '../engines/zetaZero';
import { goldbachCount, sievePrimes, singularSeries } from '../engines/goldbachSieves';
import { solveCdcl } from '../engines/pVsNpWitness';
import { mulberry32 } from '../engines/yangMillsGap';
import { formatTick, readableInterval } from './chartScale';
import { motionAllowed } from './motion';
import { fermatHodgeAnalysis, hodgeCompleteIntersection } from '../engines/hodgeCycles';

type VisualKind =
  | 'curve'
  | 'bar'
  | 'unit-circle'
  | 'geometry'
  | 'matrix2d'
  | 'wave-anim'
  | 'elliptic-curve';

export interface ResolvedVisualSpec {
  kind: VisualKind;
  subtitle: string;
  params: EqParamSpec[];
  xRange?: [number, number];
  /** Parameter that sets the right end of the x axis. */
  xMaxKey?: string;
  xLabel?: string;
  yLabel?: string;
  evalCurve?: (x: number, p: Record<string, number>) => number;
  evalCurve2?: (x: number, p: Record<string, number>) => number;
  curveLabels?: [string, string?];
  evalBars?: (p: Record<string, number>) => { label: string; value: number; color?: string }[];
  evalScalar?: (p: Record<string, number>) => { label: string; value: string };
  geomType?: 'rect' | 'box' | 'triangle' | 'circle' | 'pythag' | 'sphere' | 'cosine-tri' | 'points' | 'polyhedron';
  animType?: 'heat' | 'wave' | 'quantum' | 'em' | 'vortex';
}

const PRIME_CACHE = sievePrimes(2500);

function fact(n: number): number {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}

function choose(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  return fact(n) / (fact(k) * fact(n - k));
}

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a)), y = Math.abs(Math.round(b));
  while (y) { const t = x % y; x = y; y = t; }
  return x || 1;
}

function factorize(n: number): [number, number][] {
  let m = Math.max(2, Math.round(n));
  const out: [number, number][] = [];
  for (let p = 2; p * p <= m; p++) {
    if (m % p === 0) {
      let e = 0;
      while (m % p === 0) { m /= p; e++; }
      out.push([p, e]);
    }
  }
  if (m > 1) out.push([m, 1]);
  return out;
}

/** Midpoint rule. */
function integrate(f: (x: number) => number, a: number, b: number, n = 400): number {
  let sum = 0;
  for (let i = 0; i < n; i++) sum += f(a + ((i + 0.5) * (b - a)) / n);
  return (sum * (b - a)) / n;
}

/** (1/2 pi i) times the integral of f(z) dz over the circle |z| = R, by the trapezoidal rule with n points. */
function contourMean(f: (x: number, y: number) => [number, number], R: number, n: number): number {
  let sum = 0;
  for (let j = 0; j < n; j++) {
    const a = (2 * Math.PI * (j + 0.5)) / n;
    const x = R * Math.cos(a), y = R * Math.sin(a);
    const [re, im] = f(x, y);
    sum += re * x - im * y; // real part of f(z) z
  }
  return sum / n;
}

/** ln Gamma(x) for x > 0: Stirling series after shifting the argument up. */
function lnGamma(x: number): number {
  let shift = 0;
  while (x < 10) shift += Math.log(x++);
  const x2 = x * x;
  return (x - 0.5) * Math.log(x) - x + 0.5 * Math.log(2 * Math.PI) + 1 / (12 * x) - 1 / (360 * x * x2) + 1 / (1260 * x * x2 * x2) - 1 / (1680 * x * x2 ** 3) - shift;
}

/** Completed zeta function on the real axis, s > -2: xi(s) = (s - 1) pi^(-s/2) Gamma(s/2 + 1) zeta(s). */
function xiReal(s: number): number {
  return Math.abs(s - 1) < 1e-9 ? 0.5 : (s - 1) * Math.exp(lnGamma(s / 2 + 1) - (s / 2) * Math.log(Math.PI)) * zetaAt(s, 0).re;
}

/** Logarithmic integral with lower limit 2. */
function Li(x: number): number {
  return integrate((u) => Math.exp(u) / u, Math.LN2, Math.log(x), 200);
}

function primeCount(x: number): number {
  let c = 0;
  for (const pr of PRIME_CACHE.primes) { if (pr <= x) c++; else break; }
  return c;
}

/** Eigenvalues of [[a, b], [c, d]] as a readable text. */
function eigenvalues(p: Record<string, number>): { real: [number, number] | null; text: string } {
  const tr = p.a + p.d, det = p.a * p.d - p.b * p.c;
  const disc = tr * tr / 4 - det;
  if (disc < 0) return { real: null, text: `${(tr / 2).toFixed(3)} ± ${Math.sqrt(-disc).toFixed(3)}i` };
  const r = Math.sqrt(disc);
  return { real: [tr / 2 + r, tr / 2 - r], text: `${(tr / 2 + r).toFixed(3)} and ${(tr / 2 - r).toFixed(3)}` };
}

function singularValues(p: Record<string, number>): [number, number] {
  const f = p.a ** 2 + p.b ** 2 + p.c ** 2 + p.d ** 2, det = Math.abs(p.a * p.d - p.b * p.c);
  const s1 = Math.sqrt((f + Math.sqrt(Math.max(0, f * f - 4 * det * det))) / 2);
  return [s1, s1 > 0 ? det / s1 : 0];
}

function complexText(re: number, im: number): string {
  // cos 270° is −2e-16 in double precision; it should read 0.000, not -0.000.
  const [a, b] = [re, im].map((x) => (Math.abs(x) < 5e-4 ? 0 : x));
  return `${a.toFixed(3)} ${b < 0 ? '−' : '+'} ${Math.abs(b).toFixed(3)}i`;
}

/** Share of satisfiable random 3-SAT formulas, solved one by one with the CDCL solver. */
export function satisfiableShare(n: number, alpha: number, trials: number): number {
  const rng = mulberry32(n * 1000 + Math.round(alpha * 100));
  let sat = 0;
  for (let t = 0; t < trials; t++) {
    const clauses = Array.from({ length: Math.round(alpha * n) }, () => {
      const vs = new Set<number>();
      while (vs.size < 3) vs.add(Math.floor(rng() * n));
      return [...vs].map((v) => 2 * v + (rng() < 0.5 ? 0 : 1));
    });
    if (solveCdcl(n, clauses).status === 'sat') sat++;
  }
  return sat / trials;
}

/** Conflicts the CDCL solver needs to refute "holes + 1 pigeons fit into the holes". */
export function pigeonholeConflicts(holes: number): { status: string; conflicts: number } {
  const v = (p: number, h: number) => 2 * (p * holes + h);
  const clauses: number[][] = [];
  for (let p = 0; p <= holes; p++) clauses.push(Array.from({ length: holes }, (_, h) => v(p, h)));
  for (let h = 0; h < holes; h++) for (let p = 0; p <= holes; p++) for (let q = 0; q < p; q++) clauses.push([v(p, h) + 1, v(q, h) + 1]);
  const { status, conflicts } = solveCdcl((holes + 1) * holes, clauses);
  return { status, conflicts };
}

const FERMAT_PRIMES = [5, 7, 11, 13, 17, 19];

// Every equation has a visual with at least one parameter. What is a model and not a computation says so.
export function getEquationVisualSpec(eq: EquationEntry): ResolvedVisualSpec {
  if (eq.id === 22) {
    return {
      kind: 'curve',
      subtitle: 'The parabola y = ax² + bx + c; real roots are its crossings of the axis',
      params: eq.interactive!.params,
      xRange: [-5, 5],
      xLabel: 'x',
      yLabel: 'y',
      evalCurve: eq.interactive!.evalY,
      evalScalar: (p) => {
        if (p.a === 0) return { label: 'Roots', value: 'a = 0: not quadratic' };
        const disc = p.b * p.b - 4 * p.a * p.c, m = -p.b / (2 * p.a), r = Math.sqrt(Math.abs(disc)) / Math.abs(2 * p.a);
        return { label: 'Roots', value: disc < 0 ? `${m.toFixed(4)} ± ${r.toFixed(4)}i` : disc === 0 ? `${m.toFixed(4)} (double)` : `${(m - r).toFixed(4)} and ${(m + r).toFixed(4)}` };
      },
    };
  }
  // Use custom interactive curve from catalog if present
  if (eq.interactive?.evalY && eq.interactive.xRange) {
    return {
      kind: 'curve',
      subtitle: 'Interactive function explorer (hover canvas to probe exact values)',
      params: eq.interactive.params,
      xRange: eq.interactive.xRange,
      xLabel: eq.interactive.xLabel ?? 'x',
      yLabel: eq.interactive.yLabel ?? 'f(x)',
      evalCurve: eq.interactive.evalY,
      evalScalar: eq.interactive.evalScalar
        ? (p) => {
            const s = eq.interactive!.evalScalar!(p);
            return { label: s.label, value: `${s.value.toFixed(4)} ${s.unit ?? ''}`.trim() };
          }
        : undefined,
    };
  }

  switch (eq.id) {
    case 1:
      return {
        kind: 'bar',
        subtitle: 'Visual block comparison of a + b vs b + a',
        params: [
          { key: 'a', label: 'a', min: 1, max: 20, step: 1, defaultVal: 7 },
          { key: 'b', label: 'b', min: 1, max: 20, step: 1, defaultVal: 5 },
        ],
        evalBars: (p) => [
          { label: 'a', value: p.a, color: '#38bdf8' },
          { label: 'b', value: p.b, color: '#a855f7' },
          { label: 'a + b', value: p.a + p.b, color: '#4ade80' },
          { label: 'b + a', value: p.b + p.a, color: '#4ade80' },
        ],
        evalScalar: (p) => ({ label: 'a + b = b + a', value: String(p.a + p.b) }),
      };
    case 2:
      return {
        kind: 'bar',
        subtitle: 'Area tiling: a(b + c) splits into ab + ac',
        params: [
          { key: 'a', label: 'a', min: 1, max: 12, step: 1, defaultVal: 4 },
          { key: 'b', label: 'b', min: 1, max: 12, step: 1, defaultVal: 3 },
          { key: 'c', label: 'c', min: 1, max: 12, step: 1, defaultVal: 5 },
        ],
        evalBars: (p) => [
          { label: 'a·b', value: p.a * p.b, color: '#38bdf8' },
          { label: 'a·c', value: p.a * p.c, color: '#a855f7' },
          { label: 'a(b+c)', value: p.a * (p.b + p.c), color: '#4ade80' },
        ],
        evalScalar: (p) => ({ label: 'ab + ac = a(b+c)', value: `${p.a * p.b} + ${p.a * p.c} = ${p.a * (p.b + p.c)}` }),
      };
    case 3:
      return {
        kind: 'bar',
        subtitle: 'Common-denominator fraction addition',
        params: [
          { key: 'a', label: 'a', min: 1, max: 9, step: 1, defaultVal: 1 },
          { key: 'b', label: 'b', min: 1, max: 9, step: 1, defaultVal: 3 },
          { key: 'c', label: 'c', min: 1, max: 9, step: 1, defaultVal: 1 },
          { key: 'd', label: 'd', min: 1, max: 9, step: 1, defaultVal: 4 },
        ],
        evalBars: (p) => [
          { label: `${p.a}/${p.b}`, value: p.a / p.b, color: '#38bdf8' },
          { label: `${p.c}/${p.d}`, value: p.c / p.d, color: '#a855f7' },
          { label: 'Sum', value: p.a / p.b + p.c / p.d, color: '#4ade80' },
        ],
        evalScalar: (p) => ({ label: '(ad+bc)/(bd)', value: `${p.a * p.d + p.b * p.c}/${p.b * p.d} = ${(p.a / p.b + p.c / p.d).toFixed(4)}` }),
      };
    case 4:
      return {
        kind: 'bar',
        subtitle: 'Euclidean quotient blocks b·q plus remainder r',
        params: [
          { key: 'a', label: 'Dividend a', min: 5, max: 80, step: 1, defaultVal: 29 },
          { key: 'b', label: 'Divisor b', min: 2, max: 15, step: 1, defaultVal: 6 },
        ],
        evalBars: (p) => {
          const q = Math.floor(p.a / p.b);
          const r = p.a % p.b;
          return [
            { label: 'a', value: p.a, color: '#38bdf8' },
            { label: `b·q (${p.b}×${q})`, value: p.b * q, color: '#4ade80' },
            { label: 'rem r', value: r, color: '#facc15' },
          ];
        },
        evalScalar: (p) => ({ label: 'a = b·q + r', value: `${p.a} = ${p.b}·${Math.floor(p.a / p.b)} + ${p.a % p.b}` }),
      };
    case 5:
      return {
        kind: 'geometry',
        geomType: 'rect',
        subtitle: 'Live scaled rectangle & unit-square area',
        params: [
          { key: 'w', label: 'Width w', min: 1, max: 12, step: 0.5, defaultVal: 7 },
          { key: 'h', label: 'Height h', min: 1, max: 10, step: 0.5, defaultVal: 4.5 },
        ],
        evalScalar: (p) => ({ label: 'Area A = w·h', value: (p.w * p.h).toFixed(2) }),
      };
    case 6:
      return {
        kind: 'geometry',
        geomType: 'triangle',
        subtitle: 'Live triangle inside its enclosing bounding box',
        params: [
          { key: 'b', label: 'Base b', min: 2, max: 14, step: 0.5, defaultVal: 8 },
          { key: 'h', label: 'Height h', min: 1, max: 10, step: 0.5, defaultVal: 5 },
        ],
        evalScalar: (p) => ({ label: 'Area A = ½bh', value: (0.5 * p.b * p.h).toFixed(2) }),
      };
    case 7:
    case 8:
      return {
        kind: 'geometry',
        geomType: 'circle',
        subtitle: 'Interactive circle radius, circumference & disk area',
        params: [{ key: 'r', label: 'Radius r', min: 0.5, max: 10, step: 0.5, defaultVal: 4 }],
        evalScalar: (p) =>
          eq.id === 7
            ? { label: 'C = 2πr', value: (2 * Math.PI * p.r).toFixed(4) }
            : { label: 'A = πr²', value: (Math.PI * p.r * p.r).toFixed(4) },
      };
    case 9:
      return {
        kind: 'geometry',
        geomType: 'cosine-tri',
        subtitle: 'Two sides and angle C given; the angles α and β follow from the law of cosines',
        params: [
          { key: 'a', label: 'Side a', min: 3, max: 10, step: 0.5, defaultVal: 6 },
          { key: 'b', label: 'Side b', min: 3, max: 10, step: 0.5, defaultVal: 7 },
          { key: 'C', label: 'Angle C (°)', min: 20, max: 140, step: 2, defaultVal: 60 },
        ],
        evalScalar: (p) => {
          const C = (p.C * Math.PI) / 180;
          const c = Math.sqrt(p.a * p.a + p.b * p.b - 2 * p.a * p.b * Math.cos(C));
          const deg = (x: number) => (Math.acos(Math.max(-1, Math.min(1, x))) * 180) / Math.PI;
          const A = deg((p.b * p.b + c * c - p.a * p.a) / (2 * p.b * c));
          const B = deg((p.a * p.a + c * c - p.b * p.b) / (2 * p.a * c));
          return { label: 'α + β + γ', value: `${A.toFixed(2)}° + ${B.toFixed(2)}° + ${p.C.toFixed(2)}° = ${(A + B + p.C).toFixed(2)}°` };
        },
      };
    case 10:
      return {
        kind: 'curve',
        subtitle: 'Distance d(t) = v·t trajectory',
        params: [{ key: 'v', label: 'Speed v (m/s)', min: 1, max: 30, step: 1, defaultVal: 12 }],
        xRange: [0, 10],
        xLabel: 'Time t (s)',
        yLabel: 'Distance d (m)',
        evalCurve: (t, p) => p.v * t,
        evalScalar: (p) => ({ label: 'd at t=10s', value: `${(p.v * 10).toFixed(1)} m` }),
      };
    case 11:
    case 42:
      return {
        kind: 'bar',
        subtitle: 'Sample observations, balance point (mean) & variance spread',
        params: [
          { key: 'x1', label: 'x₁', min: 1, max: 20, step: 1, defaultVal: 4 },
          { key: 'x2', label: 'x₂', min: 1, max: 20, step: 1, defaultVal: 8 },
          { key: 'x3', label: 'x₃', min: 1, max: 20, step: 1, defaultVal: 11 },
          { key: 'x4', label: 'x₄', min: 1, max: 20, step: 1, defaultVal: 17 },
        ],
        evalBars: (p) => {
          const m = (p.x1 + p.x2 + p.x3 + p.x4) / 4;
          return [
            { label: 'x₁', value: p.x1, color: '#38bdf8' },
            { label: 'x₂', value: p.x2, color: '#38bdf8' },
            { label: 'x₃', value: p.x3, color: '#38bdf8' },
            { label: 'x₄', value: p.x4, color: '#38bdf8' },
            { label: 'Mean', value: m, color: '#4ade80' },
          ];
        },
        evalScalar: (p) => {
          const xs = [p.x1, p.x2, p.x3, p.x4];
          const m = xs.reduce((a, b) => a + b, 0) / 4;
          const v = xs.reduce((a, b) => a + (b - m) ** 2, 0) / 3;
          return eq.id === 11
            ? { label: 'Arithmetic Mean', value: m.toFixed(3) }
            : { label: 'Sample Variance s²', value: `${v.toFixed(3)} (s = ${Math.sqrt(v).toFixed(3)})` };
        },
      };
    case 12:
      return {
        kind: 'curve',
        subtitle: 'Triangular number growth T(n) = n(n+1)/2',
        params: [{ key: 'n', label: 'Upper bound n', min: 2, max: 100, step: 1, defaultVal: 25 }],
        xRange: [0, 25],
        xMaxKey: 'n',
        xLabel: 'n',
        yLabel: 'T(n)',
        evalCurve: (x) => (x * (x + 1)) / 2,
        evalScalar: (p) => ({ label: `T(${p.n})`, value: String((p.n * (p.n + 1)) / 2) }),
      };
    case 13:
      return {
        kind: 'geometry',
        geomType: 'box',
        subtitle: 'Prism with edges l, w and h',
        params: [
          { key: 'l', label: 'Length l', min: 1, max: 10, step: 0.5, defaultVal: 6 },
          { key: 'w', label: 'Width w', min: 1, max: 10, step: 0.5, defaultVal: 4 },
          { key: 'h', label: 'Height h', min: 1, max: 10, step: 0.5, defaultVal: 3 },
        ],
        evalScalar: (p) => ({ label: 'V = l·w·h', value: (p.l * p.w * p.h).toFixed(3) }),
      };
    case 14:
    case 15:
      return {
        kind: 'geometry',
        geomType: 'sphere',
        subtitle: 'Sphere of radius r',
        params: [{ key: 'r', label: 'Radius r', min: 1, max: 10, step: 0.5, defaultVal: 3 }],
        evalScalar: (p) =>
          eq.id === 14
            ? { label: 'Sphere V = 4/3 πr³', value: ((4 / 3) * Math.PI * p.r ** 3).toFixed(3) }
            : { label: 'Surface S = 4πr²', value: (4 * Math.PI * p.r ** 2).toFixed(3) },
      };
    case 16:
      return {
        kind: 'curve',
        subtitle: 'Exponential scaling a^x and shift a^(x+m) = a^m·a^x',
        params: [
          { key: 'a', label: 'Base a', min: 1.1, max: 3, step: 0.1, defaultVal: 2 },
          { key: 'm', label: 'Exponent shift m', min: 0, max: 3, step: 0.5, defaultVal: 1 },
        ],
        xRange: [0, 4],
        xLabel: 'n',
        yLabel: 'a^(m+n)',
        evalCurve: (x, p) => Math.pow(p.a, x),
        evalCurve2: (x, p) => Math.pow(p.a, x + p.m),
        curveLabels: ['a^n', 'a^(m+n)'],
      };
    case 17:
      return {
        kind: 'bar',
        subtitle: 'Live prime-power factorization spectrum of n',
        params: [{ key: 'n', label: 'Integer n', min: 12, max: 1200, step: 1, defaultVal: 360 }],
        evalBars: (p) => factorize(p.n).map(([pr, ex]) => ({ label: `p=${pr}`, value: ex, color: '#38bdf8' })),
        evalScalar: (p) => ({
          label: 'Prime Factorization',
          value: factorize(p.n).map(([pr, ex]) => (ex > 1 ? `${pr}^${ex}` : `${pr}`)).join(' × '),
        }),
      };
    case 18:
      return {
        kind: 'bar',
        subtitle: 'Live GCD vs LCM comparison',
        params: [
          { key: 'a', label: 'a', min: 2, max: 60, step: 1, defaultVal: 18 },
          { key: 'b', label: 'b', min: 2, max: 60, step: 1, defaultVal: 24 },
        ],
        evalBars: (p) => {
          const g = gcd(p.a, p.b);
          const l = (p.a * p.b) / g;
          return [
            { label: 'a', value: p.a, color: '#38bdf8' },
            { label: 'b', value: p.b, color: '#a855f7' },
            { label: 'gcd', value: g, color: '#4ade80' },
            { label: 'lcm', value: l, color: '#facc15' },
          ];
        },
        evalScalar: (p) => {
          const g = gcd(p.a, p.b);
          return { label: 'gcd · lcm = a·b', value: `${g} · ${(p.a * p.b) / g} = ${p.a * p.b}` };
        },
      };
    case 19:
      return {
        kind: 'bar',
        subtitle: 'Old value, new value and the change relative to the old value',
        params: [
          { key: 'old', label: 'Old value', min: 10, max: 200, step: 5, defaultVal: 80 },
          { key: 'new', label: 'New value', min: 0, max: 200, step: 5, defaultVal: 100 },
        ],
        evalBars: (p) => [
          { label: 'old', value: p.old, color: '#38bdf8' },
          { label: 'new', value: p.new, color: '#a855f7' },
          { label: 'new − old', value: p.new - p.old, color: '#4ade80' },
        ],
        evalScalar: (p) => ({ label: 'Change', value: `${(((p.new - p.old) / p.old) * 100).toFixed(2)} %` }),
      };
    case 20:
      return {
        kind: 'curve',
        subtitle: 'Simple interest: the value grows on a straight line',
        params: [
          { key: 'P', label: 'Initial P', min: 10, max: 200, step: 10, defaultVal: 100 },
          { key: 'r', label: 'Rate r', min: 0.02, max: 0.3, step: 0.02, defaultVal: 0.08 },
        ],
        xRange: [0, 15],
        xLabel: 'Periods t',
        yLabel: 'Value A(t)',
        evalCurve: (t, p) => p.P * (1 + p.r * t),
        evalScalar: (p) => ({ label: 'After 10 periods', value: `${(p.P * (1 + p.r * 10)).toFixed(2)} (+${(p.r * 1000).toFixed(0)} %)` }),
      };
    case 21:
      return {
        kind: 'geometry',
        geomType: 'pythag',
        subtitle: 'Interactive Euclidean right triangle',
        params: [
          { key: 'a', label: 'Leg a', min: 1, max: 12, step: 0.5, defaultVal: 3 },
          { key: 'b', label: 'Leg b', min: 1, max: 12, step: 0.5, defaultVal: 4 },
        ],
        evalScalar: (p) => ({ label: 'c = √(a² + b²)', value: Math.hypot(p.a, p.b).toFixed(4) }),
      };
    case 23:
      return {
        kind: 'curve',
        subtitle: 'Difference of squares x² − b² = (x − b)(x + b) with roots at ±b',
        params: [{ key: 'b', label: 'Root b', min: 0.5, max: 4, step: 0.25, defaultVal: 2 }],
        xRange: [-5, 5],
        xLabel: 'x',
        yLabel: 'x² − b²',
        evalCurve: (x, p) => x * x - p.b * p.b,
      };
    case 24:
      return {
        kind: 'bar',
        subtitle: 'Row n of Pascal’s Triangle — Binomial Coefficients C(n, k)',
        params: [{ key: 'n', label: 'Power n', min: 2, max: 12, step: 1, defaultVal: 8 }],
        evalBars: (p) =>
          Array.from({ length: Math.round(p.n) + 1 }, (_, k) => ({
            label: `${k}`,
            value: choose(Math.round(p.n), k),
            color: '#38bdf8',
          })),
        evalScalar: (p) => ({ label: 'Sum Σ C(n,k) = 2^n', value: String(Math.pow(2, Math.round(p.n))) }),
      };
    case 39:
      return {
        kind: 'bar',
        subtitle: 'Ordered selections P(n, k) = n!/(n−k)! and unordered selections C(n, k)',
        params: [
          { key: 'n', label: 'Set size n', min: 1, max: 10, step: 1, defaultVal: 5 },
          { key: 'k', label: 'Selected k', min: 0, max: 10, step: 1, defaultVal: 2 },
        ],
        evalBars: (p) => [
          { label: 'P(n, k)', value: choose(p.n, p.k) * fact(p.k), color: '#a855f7' },
          { label: 'k!', value: fact(p.k), color: '#94a3b8' },
          { label: 'C(n, k)', value: choose(p.n, p.k), color: '#4ade80' },
        ],
        evalScalar: (p) => ({ label: 'P = C · k!', value: `${choose(p.n, p.k) * fact(p.k)} = ${choose(p.n, p.k)} · ${fact(p.k)}` }),
      };
    case 25:
    case 26:
      return {
        kind: 'bar',
        subtitle: 'Partial sums S_k = a(1 − r^k)/(1 − r) approaching a/(1 − r)',
        params: [
          { key: 'a', label: 'First term a', min: 1, max: 10, step: 1, defaultVal: 4 },
          { key: 'r', label: 'Ratio r', min: 0.1, max: 0.9, step: 0.05, defaultVal: 0.5 },
        ],
        evalBars: (p) =>
          Array.from({ length: 10 }, (_, k) => ({
            label: `k=${k + 1}`,
            value: p.a * ((1 - Math.pow(p.r, k + 1)) / (1 - p.r)),
            color: '#4ade80',
          })),
        evalScalar: (p) => ({ label: 'Infinite Limit a/(1−r)', value: (p.a / (1 - p.r)).toFixed(4) }),
      };
    case 27:
      return {
        kind: 'bar',
        subtitle: 'log_b x and log_b y add up to log_b(xy)',
        params: [
          { key: 'x', label: 'x', min: 0.5, max: 20, step: 0.5, defaultVal: 4 },
          { key: 'y', label: 'y', min: 0.5, max: 20, step: 0.5, defaultVal: 8 },
          { key: 'b', label: 'Base b', min: 1.5, max: 10, step: 0.5, defaultVal: 2 },
        ],
        evalBars: (p) => {
          const l = (v: number) => Math.log(v) / Math.log(p.b);
          return [
            { label: 'log x', value: l(p.x), color: '#38bdf8' },
            { label: 'log y', value: l(p.y), color: '#a855f7' },
            { label: 'log(xy)', value: l(p.x * p.y), color: '#4ade80' },
          ];
        },
      };
    case 28:
      return {
        kind: 'curve',
        subtitle: 'log_b x is ln x times the constant 1/ln b',
        params: [{ key: 'b', label: 'Base b', min: 1.5, max: 10, step: 0.5, defaultVal: 2 }],
        xRange: [0.1, 16],
        xLabel: 'x',
        yLabel: 'log_b(x)',
        evalCurve: (x, p) => Math.log(x) / Math.log(p.b),
        evalCurve2: (x) => Math.log(x),
        curveLabels: ['log_b(x)', 'ln(x)'],
        evalScalar: (p) => ({ label: 'Factor 1/ln b', value: (1 / Math.log(p.b)).toFixed(5) }),
      };
    case 32:
      return {
        kind: 'unit-circle',
        subtitle: 'The point at angle α + β; its height is sin(α + β)',
        params: [
          { key: 'alpha', label: 'α (deg)', min: 0, max: 180, step: 5, defaultVal: 40 },
          { key: 'beta', label: 'β (deg)', min: 0, max: 180, step: 5, defaultVal: 30 },
        ],
        evalScalar: (p) => {
          const a = (p.alpha * Math.PI) / 180, b = (p.beta * Math.PI) / 180;
          return { label: 'sin α cos β + cos α sin β = sin(α + β)', value: `${(Math.sin(a) * Math.cos(b)).toFixed(4)} + ${(Math.cos(a) * Math.sin(b)).toFixed(4)} = ${Math.sin(a + b).toFixed(4)}` };
        },
      };
    case 29:
    case 38:
    case 46:
      return {
        kind: 'unit-circle',
        subtitle: 'Interactive unit-circle phasor e^(iθ) = cos θ + i sin θ & n-th power',
        params: [
          { key: 'theta', label: 'Angle θ (deg)', min: 0, max: 360, step: 5, defaultVal: 45 },
          { key: 'n', label: 'Power / Harmonic n', min: 1, max: 6, step: 1, defaultVal: eq.id === 38 ? 3 : 1 },
        ],
        evalScalar: (p) => {
          const rad = (p.theta * Math.PI) / 180;
          const nRad = rad * p.n;
          const cos = Math.cos(nRad), sin = Math.sin(nRad);
          return eq.id === 29
            ? { label: 'sin² + cos²', value: `${(sin * sin).toFixed(4)} + ${(cos * cos).toFixed(4)} = ${(sin * sin + cos * cos).toFixed(4)}` }
            : { label: `e^(i·${p.n}θ)`, value: complexText(cos, sin) };
        },
      };
    case 30:
    case 31:
      return {
        kind: 'geometry',
        geomType: 'cosine-tri',
        subtitle: 'Interactive triangle solving side c & circumradius R live',
        params: [
          { key: 'a', label: 'Side a', min: 2, max: 12, step: 0.5, defaultVal: 6 },
          { key: 'b', label: 'Side b', min: 2, max: 12, step: 0.5, defaultVal: 8 },
          { key: 'C', label: 'Angle C (°)', min: 15, max: 155, step: 5, defaultVal: 70 },
        ],
        evalScalar: (p) => {
          const rad = (p.C * Math.PI) / 180;
          const c = Math.sqrt(p.a * p.a + p.b * p.b - 2 * p.a * p.b * Math.cos(rad));
          return eq.id === 30
            ? { label: 'Side c', value: c.toFixed(4) }
            : { label: 'Circumdiameter 2R = c/sin(C)', value: (c / Math.sin(rad)).toFixed(4) };
        },
      };
    case 33:
      return {
        kind: 'geometry',
        geomType: 'points',
        subtitle: 'Two points and the right triangle between them',
        params: [
          { key: 'x1', label: 'x₁', min: -8, max: 8, step: 1, defaultVal: -3 },
          { key: 'y1', label: 'y₁', min: -4, max: 4, step: 1, defaultVal: -2 },
          { key: 'x2', label: 'x₂', min: -8, max: 8, step: 1, defaultVal: 5 },
          { key: 'y2', label: 'y₂', min: -4, max: 4, step: 1, defaultVal: 3 },
        ],
        evalScalar: (p) => ({ label: 'd(P, Q)', value: `√(${(p.x2 - p.x1) ** 2} + ${(p.y2 - p.y1) ** 2}) = ${Math.hypot(p.x2 - p.x1, p.y2 - p.y1).toFixed(4)}` }),
      };
    case 35:
      return {
        kind: 'geometry',
        geomType: 'circle',
        subtitle: 'All points at distance r from the centre (h, k)',
        params: [
          { key: 'h', label: 'Centre h', min: -6, max: 6, step: 1, defaultVal: 2 },
          { key: 'k', label: 'Centre k', min: -4, max: 4, step: 1, defaultVal: 1 },
          { key: 'r', label: 'Radius r', min: 0.5, max: 4, step: 0.5, defaultVal: 3 },
        ],
        evalScalar: (p) => {
          const c = p.h * p.h + p.k * p.k - p.r * p.r;
          return { label: 'The origin lies', value: c === 0 ? 'on the circle' : c < 0 ? 'inside the circle' : 'outside the circle' };
        },
      };
    case 34:
      return {
        kind: 'curve',
        subtitle: 'Interactive linear equation y = mx + b',
        params: [
          { key: 'm', label: 'Slope m', min: -4, max: 4, step: 0.25, defaultVal: 1.5 },
          { key: 'b', label: 'Intercept b', min: -5, max: 5, step: 0.5, defaultVal: 1 },
        ],
        xRange: [-5, 5],
        xLabel: 'x',
        yLabel: 'y = mx + b',
        evalCurve: (x, p) => p.m * x + p.b,
      };
    case 37:
      return {
        kind: 'curve',
        subtitle: 'Convergence of (1 + 1/n)^n → e ≈ 2.7182818',
        params: [{ key: 'maxN', label: 'Max n', min: 10, max: 100, step: 5, defaultVal: 40 }],
        xRange: [1, 40],
        xMaxKey: 'maxN',
        xLabel: 'n',
        yLabel: '(1 + 1/n)^n',
        evalCurve: (x) => Math.pow(1 + 1 / Math.max(1, x), Math.max(1, x)),
        evalCurve2: () => Math.E,
        curveLabels: ['(1+1/n)^n', 'e'],
      };
    case 40:
      return {
        kind: 'bar',
        subtitle: 'Bayesian update from Prior P(A) to Posterior P(A|B)',
        params: [
          { key: 'prior', label: 'Prior P(A)', min: 0.01, max: 0.9, step: 0.01, defaultVal: 0.1 },
          { key: 'sens', label: 'Likelihood P(B|A)', min: 0.5, max: 0.99, step: 0.01, defaultVal: 0.95 },
          { key: 'fpr', label: 'False Pos P(B|¬A)', min: 0.01, max: 0.5, step: 0.01, defaultVal: 0.08 },
        ],
        evalBars: (p) => {
          const pb = p.sens * p.prior + p.fpr * (1 - p.prior);
          const post = (p.sens * p.prior) / pb;
          return [
            { label: 'Prior P(A)', value: p.prior, color: '#94a3b8' },
            { label: 'Evidence P(B)', value: pb, color: '#38bdf8' },
            { label: 'Post P(A|B)', value: post, color: '#4ade80' },
          ];
        },
        evalScalar: (p) => {
          const pb = p.sens * p.prior + p.fpr * (1 - p.prior);
          return { label: 'Posterior P(A|B)', value: `${(((p.sens * p.prior) / pb) * 100).toFixed(2)}%` };
        },
      };
    case 41:
      return {
        kind: 'bar',
        subtitle: 'Binomial probability mass function P(X = k)',
        params: [
          { key: 'n', label: 'Trials n', min: 4, max: 14, step: 1, defaultVal: 10 },
          { key: 'p', label: 'Prob p', min: 0.1, max: 0.9, step: 0.05, defaultVal: 0.45 },
        ],
        evalBars: (p) => {
          const n = Math.round(p.n);
          return Array.from({ length: n + 1 }, (_, k) => ({
            label: `${k}`,
            value: choose(n, k) * Math.pow(p.p, k) * Math.pow(1 - p.p, n - k),
            color: '#a855f7',
          }));
        },
        evalScalar: (p) => ({ label: 'Expected E[X] = np', value: (p.n * p.p).toFixed(2) }),
      };
    case 43:
    case 44:
      return {
        kind: 'curve',
        subtitle: eq.id === 43 ? 'Velocity v(t) = (F/m)t from rest, with constant force and mass' : 'Inverse-square gravitational force F(r) = G m₁m₂ / r²',
        params:
          eq.id === 43
            ? [
                { key: 'F', label: 'Force F (N)', min: 1, max: 50, step: 1, defaultVal: 15 },
                { key: 'm', label: 'Mass m (kg)', min: 1, max: 20, step: 1, defaultVal: 5 },
              ]
            : [{ key: 'k', label: 'Strength G·m₁m₂', min: 1, max: 20, step: 1, defaultVal: 8 }],
        xRange: [0.5, 6],
        xLabel: eq.id === 43 ? 'Time t (s)' : 'Separation r',
        yLabel: eq.id === 43 ? 'Velocity v(t)' : 'Force F(r)',
        evalCurve: (x, p) => (eq.id === 43 ? (p.F / p.m) * x : p.k / (x * x)),
      };
    case 45:
      return {
        kind: 'geometry',
        geomType: 'polyhedron',
        subtitle: 'Interactive rotating 3D Platonic solids — V − E + F = 2 invariant',
        params: [{ key: 'solid', label: 'Solid (0=Tetra, 1=Cube, 2=Octa)', min: 0, max: 2, step: 1, defaultVal: 1 }],
        evalScalar: (p) => {
          const s = Math.round(p.solid);
          if (s === 0) return { label: 'Tetrahedron', value: 'V=4, E=6, F=4 → χ = 2' };
          if (s === 1) return { label: 'Cube', value: 'V=8, E=12, F=6 → χ = 2' };
          return { label: 'Octahedron', value: 'V=6, E=12, F=8 → χ = 2' };
        },
      };
    case 47:
      return {
        kind: 'curve',
        subtitle: 'f(x) = sin(kx) + 1 and its integral from 0 to x',
        params: [{ key: 'k', label: 'Frequency k', min: 0.5, max: 3, step: 0.25, defaultVal: 1 }],
        xRange: [0, 6.28],
        xLabel: 'x',
        yLabel: 'f(x) & ∫f',
        evalCurve: (x, p) => Math.sin(p.k * x) + 1,
        evalCurve2: (x, p) => x + (1 - Math.cos(p.k * x)) / p.k,
        curveLabels: ['f(x)', '∫₀ˣ f(t)dt'],
        evalScalar: (p) => ({ label: 'Midpoint sum on [0, 2] / F(2) − F(0)', value: `${integrate((x) => Math.sin(p.k * x) + 1, 0, 2).toFixed(5)} / ${(2 + (1 - Math.cos(2 * p.k)) / p.k).toFixed(5)}` }),
      };
    case 48:
      return {
        kind: 'bar',
        subtitle: 'u = x and v = sin(kx)/k on [0, b]: ∫u dv = uv − ∫v du, each integral by the midpoint rule',
        params: [
          { key: 'k', label: 'Frequency k', min: 0.5, max: 3, step: 0.25, defaultVal: 1 },
          { key: 'b', label: 'Upper end b', min: 0.5, max: 6, step: 0.5, defaultVal: 2 },
        ],
        evalBars: (p) => {
          const uv = (p.b * Math.sin(p.k * p.b)) / p.k;
          const vdu = integrate((x) => Math.sin(p.k * x) / p.k, 0, p.b);
          return [
            { label: '∫u dv', value: integrate((x) => x * Math.cos(p.k * x), 0, p.b), color: '#38bdf8' },
            { label: 'uv', value: uv, color: '#a855f7' },
            { label: '∫v du', value: vdu, color: '#facc15' },
            { label: 'uv − ∫v du', value: uv - vdu, color: '#4ade80' },
          ];
        },
      };
    case 51:
      return {
        kind: 'curve',
        subtitle: 'ln n! (continued as ln Γ(n+1)) and Stirling n ln n − n + ½ ln(2πn)',
        params: [{ key: 'nMax', label: 'Largest n', min: 2, max: 60, step: 1, defaultVal: 10 }],
        xRange: [0.2, 10],
        xMaxKey: 'nMax',
        xLabel: 'n',
        yLabel: 'ln(n!)',
        evalCurve: (x) => lnGamma(x + 1),
        evalCurve2: (x) => x * Math.log(x) - x + 0.5 * Math.log(2 * Math.PI * x),
        curveLabels: ['Exact ln(n!)', 'Stirling'],
        evalScalar: (p) => {
          const n = p.nMax;
          return { label: `Stirling / ${n}!`, value: Math.exp(n * Math.log(n) - n + 0.5 * Math.log(2 * Math.PI * n) - lnGamma(n + 1)).toFixed(6) };
        },
      };
    case 52:
      return {
        kind: 'bar',
        subtitle: 'Two vectors in the plane: |⟨u, v⟩| never exceeds ‖u‖‖v‖',
        params: [
          { key: 'u1', label: 'u₁', min: -4, max: 4, step: 0.5, defaultVal: 3 },
          { key: 'u2', label: 'u₂', min: -4, max: 4, step: 0.5, defaultVal: 1 },
          { key: 'v1', label: 'v₁', min: -4, max: 4, step: 0.5, defaultVal: 1 },
          { key: 'v2', label: 'v₂', min: -4, max: 4, step: 0.5, defaultVal: 2 },
        ],
        evalBars: (p) => [
          { label: '|⟨u, v⟩|', value: Math.abs(p.u1 * p.v1 + p.u2 * p.v2), color: '#38bdf8' },
          { label: '‖u‖‖v‖', value: Math.hypot(p.u1, p.u2) * Math.hypot(p.v1, p.v2), color: '#4ade80' },
        ],
        evalScalar: (p) => ({ label: 'Equality (u and v parallel)', value: p.u1 * p.v2 === p.u2 * p.v1 ? 'yes' : 'no' }),
      };
    case 53:
    case 54:
    case 55:
      return {
        kind: 'matrix2d',
        subtitle:
          eq.id === 53 ? 'Unit circle and its image under A; yellow lines are the real eigen-directions'
          : eq.id === 54 ? 'Image of the unit circle: an ellipse (rank 2), a segment (rank 1) or a point (rank 0)'
          : 'Unit circle and its image; yellow half-axes have the lengths σ₁ and σ₂',
        params: [
          { key: 'a', label: 'A₁₁', min: -2.5, max: 2.5, step: 0.25, defaultVal: eq.id === 54 ? 1 : 1.5 },
          { key: 'b', label: 'A₁₂', min: -2.5, max: 2.5, step: 0.25, defaultVal: eq.id === 54 ? 2 : 0.75 },
          { key: 'c', label: 'A₂₁', min: -2.5, max: 2.5, step: 0.25, defaultVal: eq.id === 54 ? 0.5 : 0.25 },
          { key: 'd', label: 'A₂₂', min: -2.5, max: 2.5, step: 0.25, defaultVal: 1.0 },
        ],
        evalScalar: (p) => {
          if (eq.id === 53) return { label: 'Eigenvalues λ', value: eigenvalues(p).text };
          if (eq.id === 55) return { label: 'Singular values', value: singularValues(p).map((x) => x.toFixed(4)).join(' and ') };
          const rank = p.a * p.d - p.b * p.c !== 0 ? 2 : p.a || p.b || p.c || p.d ? 1 : 0;
          return { label: 'rank + nullity = dim', value: `${rank} + ${2 - rank} = 2` };
        },
      };
    case 56:
      return {
        kind: 'bar',
        subtitle: 'ω = x²y dy on the rectangle [0, a] × [0, b]: both sides by the midpoint rule',
        params: [
          { key: 'a', label: 'Width a', min: 0.5, max: 3, step: 0.25, defaultVal: 2 },
          { key: 'b', label: 'Height b', min: 0.5, max: 3, step: 0.25, defaultVal: 1.5 },
        ],
        evalBars: (p) => [
          { label: '∫ dω', value: integrate((x) => integrate((y) => 2 * x * y, 0, p.b, 60), 0, p.a, 60), color: '#38bdf8' },
          // Only the right edge contributes: dy = 0 on the horizontal edges and x = 0 on the left one.
          { label: '∮ ω', value: integrate((y) => p.a * p.a * y, 0, p.b), color: '#4ade80' },
        ],
        evalScalar: (p) => ({ label: 'Exact a²b²/2', value: ((p.a * p.b) ** 2 / 2).toFixed(4) }),
      };
    case 57:
      return {
        kind: 'bar',
        subtitle: 'F = (x³, y³, z³) on a ball of radius R: volume and surface integral by the midpoint rule',
        params: [{ key: 'R', label: 'Radius R', min: 0.5, max: 2, step: 0.1, defaultVal: 1 }],
        evalBars: (p) => {
          const surface = (t: number) =>
            integrate((f) => (Math.sin(t) * Math.cos(f)) ** 4 + (Math.sin(t) * Math.sin(f)) ** 4 + Math.cos(t) ** 4, 0, 2 * Math.PI, 24) * Math.sin(t);
          return [
            { label: '∭ div F dV', value: integrate((r) => 3 * r * r * 4 * Math.PI * r * r, 0, p.R), color: '#38bdf8' },
            { label: '∬ F·dS', value: p.R ** 5 * integrate(surface, 0, Math.PI, 200), color: '#4ade80' },
          ];
        },
        evalScalar: (p) => ({ label: 'Exact 12πR⁵/5', value: ((12 * Math.PI * p.R ** 5) / 5).toFixed(4) }),
      };
    case 76:
      return {
        kind: 'wave-anim',
        animType: 'vortex',
        subtitle: 'Exact solution: 2D Taylor–Green vortices u = A(sin x cos y, −cos x sin y)·e^(−2νt), restarted at t = 10',
        params: [
          { key: 'nu', label: 'Viscosity ν', min: 0, max: 0.5, step: 0.05, defaultVal: 0.1 },
          { key: 'amp', label: 'Amplitude A', min: 0.5, max: 3, step: 0.25, defaultVal: 1.5 },
        ],
        evalScalar: (p) => ({ label: 'Speed after t = 1', value: `${(100 * Math.exp(-2 * p.nu)).toFixed(2)} % of the start` }),
      };
    case 77:
      return {
        kind: 'curve',
        subtitle: 'Burgers vortex: stretching at rate a balances diffusion, ω(r) = aΓ/(4πν)·e^(−ar²/4ν) with Γ = 1',
        params: [
          { key: 'a', label: 'Strain rate a', min: 0.5, max: 4, step: 0.25, defaultVal: 1 },
          { key: 'nu', label: 'Viscosity ν', min: 0.05, max: 0.5, step: 0.05, defaultVal: 0.1 },
        ],
        xRange: [0, 3],
        xLabel: 'Distance r from the axis',
        yLabel: 'ω(r)',
        evalCurve: (r, p) => (p.a / (4 * Math.PI * p.nu)) * Math.exp((-p.a * r * r) / (4 * p.nu)),
        evalScalar: (p) => ({ label: 'Core radius 2√(ν/a)', value: (2 * Math.sqrt(p.nu / p.a)).toFixed(4) }),
      };
    case 78:
      return {
        kind: 'curve',
        subtitle: 'Model, not a flow: peak vorticity (1 − t)^(−γ) with T* = 1. Its integral diverges only for γ ≥ 1',
        params: [{ key: 'g', label: 'Growth exponent γ', min: 0.25, max: 2, step: 0.25, defaultVal: 1 }],
        xRange: [0, 0.98],
        xLabel: 't / T*',
        yLabel: '‖ω‖∞',
        evalCurve: (t, p) => Math.pow(1 - t, -p.g),
        evalCurve2: (t, p) => (p.g === 1 ? -Math.log(1 - t) : (1 - Math.pow(1 - t, 1 - p.g)) / (1 - p.g)),
        curveLabels: ['‖ω‖∞', '∫‖ω‖∞ dt'],
        evalScalar: (p) => ({ label: 'Integral up to T*', value: p.g < 1 ? (1 / (1 - p.g)).toFixed(3) : 'infinite' }),
      };
    case 79:
      return {
        kind: 'curve',
        subtitle: '2D Taylor–Green vortices, averages over the box: E = A²/4·e^(−4νt) and Ω = A²/2·e^(−4νt)',
        params: [
          { key: 'nu', label: 'Viscosity ν', min: 0, max: 0.5, step: 0.05, defaultVal: 0.1 },
          { key: 'amp', label: 'Amplitude A', min: 0.5, max: 3, step: 0.25, defaultVal: 1.5 },
        ],
        xRange: [0, 6],
        xLabel: 'Time t',
        yLabel: 'E, Ω',
        evalCurve: (t, p) => (p.amp ** 2 / 4) * Math.exp(-4 * p.nu * t),
        evalCurve2: (t, p) => (p.amp ** 2 / 2) * Math.exp(-4 * p.nu * t),
        curveLabels: ['Energy E', 'Enstrophy Ω'],
        evalScalar: (p) => ({ label: 'dE/dt = −2νΩ at t = 0', value: (-p.nu * p.amp ** 2).toFixed(4) }),
      };
    case 58:
      return {
        kind: 'curve',
        subtitle: 'f(x) = e^(−πax²) and its transform a^(−1/2)·e^(−πξ²/a): a narrow function has a wide spectrum',
        params: [{ key: 'a', label: 'Parameter a', min: 0.25, max: 4, step: 0.25, defaultVal: 2 }],
        xRange: [-3, 3],
        xLabel: 'x or ξ',
        yLabel: 'f, f̂',
        evalCurve: (x, p) => Math.exp(-Math.PI * p.a * x * x),
        evalCurve2: (x, p) => Math.exp((-Math.PI * x * x) / p.a) / Math.sqrt(p.a),
        curveLabels: ['f(x)', 'f̂(ξ)'],
      };
    case 59:
      return {
        kind: 'curve',
        subtitle: 'Box of width w: energy of f̂(ξ) = sin(πwξ)/(πξ) between −Ξ and Ξ approaches ∫|f|² = w',
        params: [{ key: 'w', label: 'Width w', min: 0.5, max: 3, step: 0.25, defaultVal: 1 }],
        xRange: [0, 6],
        xLabel: 'Band limit Ξ',
        yLabel: 'Energy',
        evalCurve: (X, p) => (X === 0 ? 0 : 2 * integrate((k) => (Math.sin(Math.PI * p.w * k) / (Math.PI * k)) ** 2, 0, X)),
        evalCurve2: (_, p) => p.w,
        curveLabels: ['∫|f̂|² to Ξ', '∫|f|²'],
      };
    case 60:
      return {
        kind: 'curve',
        subtitle: 'f = e^z from its values on |z| = 1 only: right inside the circle, 0 outside, poor next to it',
        params: [{ key: 'n', label: 'Points on the circle', min: 8, max: 128, step: 8, defaultVal: 64 }],
        xRange: [-1.6, 1.6],
        xLabel: 'z₀ (real)',
        yLabel: 'f(z₀)',
        evalCurve: (z0, p) =>
          Math.abs(1 - Math.abs(z0)) < 0.03
            ? NaN
            : contourMean((x, y) => {
                const er = Math.exp(x) * Math.cos(y), ei = Math.exp(x) * Math.sin(y);
                const dx = x - z0, d2 = dx * dx + y * y;
                return [(er * dx + ei * y) / d2, (ei * dx - er * y) / d2];
              }, 1, p.n),
        evalCurve2: (z0) => Math.exp(z0),
        curveLabels: ['Contour integral', 'e^z₀'],
      };
    case 61:
      return {
        kind: 'curve',
        subtitle: 'f = 1/(z − 1) + c/(z − 2) on |z| = R: the integral over 2πi jumps when a pole enters the circle',
        params: [{ key: 'c', label: 'Residue c at z = 2', min: -2, max: 2, step: 0.25, defaultVal: 1.5 }],
        xRange: [0.2, 3],
        xLabel: 'Radius R',
        yLabel: '(1/2πi)∮f dz',
        evalCurve: (R, p) =>
          Math.min(Math.abs(R - 1), Math.abs(R - 2)) < 0.03
            ? NaN
            : contourMean((x, y) => {
                const d1 = (x - 1) ** 2 + y * y, d2 = (x - 2) ** 2 + y * y;
                return [(x - 1) / d1 + (p.c * (x - 2)) / d2, -y / d1 - (p.c * y) / d2];
              }, R, 600),
        evalCurve2: (R, p) => (R > 1 ? 1 : 0) + (R > 2 ? p.c : 0),
        curveLabels: ['Numerical', 'Sum of residues'],
      };
    case 75:
      return {
        kind: 'curve',
        subtitle: 'Product over the primes up to P and ζ(s) for real s > 1',
        params: [{ key: 'P', label: 'Largest prime ≤ P', min: 2, max: 100, step: 1, defaultVal: 7 }],
        xRange: [1.1, 4],
        xLabel: 's',
        yLabel: 'ζ(s)',
        evalCurve: (x, p) => PRIME_CACHE.primes.filter((q) => q <= p.P).reduce((r, q) => r / (1 - Math.pow(q, -x)), 1),
        evalCurve2: (x) => zetaAt(x, 0).re,
        curveLabels: ['Euler product', 'ζ(s)'],
      };
    case 80:
      return {
        kind: 'curve',
        subtitle: 'ξ(s) for real s, each value computed directly: the curve is symmetric about s = 1/2',
        params: [{ key: 'd', label: 'Distance d from 1/2', min: 0, max: 2, step: 0.25, defaultVal: 1.5 }],
        xRange: [-1.5, 2.5],
        xLabel: 's',
        yLabel: 'ξ(s)',
        evalCurve: (x) => xiReal(x),
        evalScalar: (p) => ({ label: `ξ(${0.5 - p.d}) and ξ(${0.5 + p.d})`, value: `${xiReal(0.5 - p.d).toFixed(8)} and ${xiReal(0.5 + p.d).toFixed(8)}` }),
      };
    case 81:
      return {
        kind: 'curve',
        subtitle: 'Z(t) and the Riemann–Siegel formula with two correction terms; sign changes are zeros of ζ',
        params: [{ key: 'shift', label: 'Window Start T₀', min: 10, max: 60, step: 5, defaultVal: 10 }],
        xRange: [0, 30],
        xLabel: 'Offset Δt (t = T₀ + Δt)',
        yLabel: 'Z(T₀ + Δt)',
        evalCurve: (dx, p) => hardyZ(p.shift + dx),
        evalCurve2: (dx, p) => riemannSiegelZ(p.shift + dx),
        curveLabels: ['Z(t)', 'Riemann–Siegel'],
        evalScalar: (p) => ({ label: `Z(${p.shift})`, value: hardyZ(p.shift).toFixed(5) }),
      };
    case 82:
      return {
        kind: 'curve',
        subtitle: 'N(T) counted with the argument principle, and the smooth part without S(T)',
        params: [{ key: 'T', label: 'Largest T', min: 30, max: 150, step: 10, defaultVal: 60 }],
        xRange: [8, 60],
        xMaxKey: 'T',
        xLabel: 'T',
        yLabel: 'N(T)',
        evalCurve: (T) => countZerosBelow(T),
        evalCurve2: (T) => (T / (2 * Math.PI)) * Math.log(T / (2 * Math.PI * Math.E)) + 7 / 8,
        curveLabels: ['N(T)', 'Smooth part'],
        evalScalar: (p) => ({ label: `N(${p.T})`, value: String(countZerosBelow(p.T)) }),
      };
    case 62:
      return {
        kind: 'wave-anim',
        animType: 'heat',
        subtitle: 'Exact spreading of a Gaussian start e^(−4x²): the peak falls and the area stays',
        params: [{ key: 'alpha', label: 'Diffusivity α', min: 0.1, max: 2.0, step: 0.1, defaultVal: 0.6 }],
      };
    case 63:
      return {
        kind: 'wave-anim',
        animType: 'wave',
        subtitle: 'Exact standing wave sin(nπx)·cos(nπct) on a string of length 1',
        params: [
          { key: 'mode', label: 'Harmonic Mode n', min: 1, max: 6, step: 1, defaultVal: 2 },
          { key: 'c', label: 'Wave Speed c', min: 0.5, max: 3.0, step: 0.25, defaultVal: 1.5 },
        ],
      };
    case 64:
      return {
        kind: 'curve',
        subtitle: 'L = q̇²/2 − 8q (throw in a constant field), q(0) = q(1) = 0: the path 4t(1 − t) and a varied path',
        params: [{ key: 'eps', label: 'Variation ε', min: -1.5, max: 1.5, step: 0.1, defaultVal: 0.6 }],
        xRange: [0, 1],
        xLabel: 't',
        yLabel: 'q(t)',
        evalCurve: (t) => 4 * t * (1 - t),
        evalCurve2: (t, p) => 4 * t * (1 - t) + p.eps * Math.sin(Math.PI * t),
        curveLabels: ['δS = 0', 'q + ε sin(πt)'],
        evalScalar: (p) => ({ label: 'S[q + εη] − S[q] = π²ε²/4', value: ((Math.PI * p.eps) ** 2 / 4).toFixed(4) }),
      };
    case 65:
      return {
        kind: 'wave-anim',
        animType: 'em',
        subtitle: 'Plane wave in vacuum: E (blue) and B (red) in phase and in perpendicular planes, moving to the right',
        params: [{ key: 'k', label: 'Wavenumber k', min: 1, max: 5, step: 0.5, defaultVal: 2 }],
      };
    case 66:
      return {
        kind: 'wave-anim',
        animType: 'quantum',
        subtitle: 'Exact free Gaussian packet with ℏ = m = 1: |ψ|² (filled) and Re ψ (line). It moves with k₀ and spreads',
        params: [
          { key: 'sx', label: 'Start width σ_x', min: 0.3, max: 1.5, step: 0.1, defaultVal: 0.6 },
          { key: 'k0', label: 'Momentum k₀', min: 1, max: 8, step: 0.5, defaultVal: 4 },
        ],
        evalScalar: (p) => ({ label: 'Width σ_x at t = 1', value: (p.sx * Math.sqrt(1 + (1 / (2 * p.sx * p.sx)) ** 2)).toFixed(4) }),
      };
    case 67:
      return {
        kind: 'curve',
        subtitle: 'Gaussian state (ℏ = 1): probability densities of position and momentum. A Gaussian reaches the bound',
        params: [{ key: 'sx', label: 'Position width σ_x', min: 0.3, max: 1.6, step: 0.1, defaultVal: 0.5 }],
        xRange: [-4, 4],
        xLabel: 'x or p',
        yLabel: 'Density',
        evalCurve: (x, p) => Math.exp(-(x * x) / (2 * p.sx * p.sx)) / (p.sx * Math.sqrt(2 * Math.PI)),
        evalCurve2: (x, p) => Math.exp(-2 * x * x * p.sx * p.sx) * p.sx * Math.sqrt(2 / Math.PI),
        curveLabels: ['|ψ(x)|²', '|φ(p)|²'],
        evalScalar: (p) => ({ label: 'σ_x · σ_p', value: `${p.sx.toFixed(2)} · ${(0.5 / p.sx).toFixed(4)} = 0.5 ℏ` }),
      };
    case 68:
      return {
        kind: 'curve',
        subtitle: 'N two-state spins with share x up: Ω = C(N, xN), entropy per spin, and its limit for N → ∞',
        params: [{ key: 'N', label: 'Spins N', min: 4, max: 200, step: 4, defaultVal: 20 }],
        xRange: [0.001, 0.999],
        xLabel: 'Share up x',
        yLabel: 'S / (N k_B)',
        evalCurve: (x, p) => (lnGamma(p.N + 1) - lnGamma(x * p.N + 1) - lnGamma((1 - x) * p.N + 1)) / p.N,
        evalCurve2: (x) => -x * Math.log(x) - (1 - x) * Math.log(1 - x),
        curveLabels: ['ln Ω / N', 'N → ∞'],
      };
    case 70:
      return {
        kind: 'bar',
        subtitle: 'Exact distribution of the sum of k independent variables, each uniform on {0, 1, 2, 3}',
        params: [{ key: 'k', label: 'Summands k', min: 1, max: 8, step: 1, defaultVal: 4 }],
        evalBars: (p) => {
          // Exact discrete convolution of k copies of uniform {0,1,2,3}
          let dist = [1];
          for (let s = 0; s < Math.round(p.k); s++) {
            const nxt = new Array<number>(dist.length + 3).fill(0);
            for (let i = 0; i < dist.length; i++) {
              for (let d = 0; d < 4; d++) nxt[i + d] += dist[i] / 4;
            }
            dist = nxt;
          }
          return dist.map((v, i) => ({ label: `${i}`, value: v, color: '#38bdf8' }));
        },
      };
    case 71:
      return {
        kind: 'bar',
        subtitle: 'G = ℤ/n and the subgroup H generated by g: |H| = n / gcd(n, g)',
        params: [
          { key: 'n', label: 'Order n of G', min: 2, max: 36, step: 1, defaultVal: 12 },
          { key: 'g', label: 'Generator g', min: 0, max: 36, step: 1, defaultVal: 8 },
        ],
        evalBars: (p) => {
          const index = gcd(p.n, p.g);
          return [
            { label: '|G|', value: p.n, color: '#38bdf8' },
            { label: '[G : H]', value: index, color: '#facc15' },
            { label: '|H|', value: p.n / index, color: '#4ade80' },
          ];
        },
        evalScalar: (p) => ({ label: '|G| = [G : H]·|H|', value: `${p.n} = ${gcd(p.n, p.g)} · ${p.n / gcd(p.n, p.g)}` }),
      };
    case 72:
      return {
        kind: 'bar',
        subtitle: 'Powers a^k mod p for k = 1 … p − 1; green bars are 1, and the last bar always is (p ∤ a)',
        params: [
          { key: 'a', label: 'Base a', min: 2, max: 12, step: 1, defaultVal: 3 },
          { key: 'i', label: 'Prime p (1 to 6: 5, 7, 11, 13, 17, 19)', min: 1, max: 6, step: 1, defaultVal: 3 },
        ],
        evalBars: (p) => {
          const mod = FERMAT_PRIMES[p.i - 1];
          let cur = 1;
          return Array.from({ length: mod - 1 }, (_, k) => {
            cur = (cur * p.a) % mod;
            return { label: `${k + 1}`, value: cur, color: cur === 1 ? '#4ade80' : '#38bdf8' };
          });
        },
        evalScalar: (p) => {
          const mod = FERMAT_PRIMES[p.i - 1];
          let cur = 1;
          for (let k = 1; k < mod; k++) cur = (cur * p.a) % mod;
          return { label: `${p.a}^${mod - 1} mod ${mod}`, value: p.a % mod === 0 ? `${cur} (p divides a: the theorem does not apply)` : String(cur) };
        },
      };
    case 73:
    case 86:
      return {
        kind: 'curve',
        subtitle: eq.id === 86 ? 'Exact prime count π(x) and the sieve bound 2x/ln(x)' : 'Exact prime count π(x) and the logarithmic integral Li(x)',
        params: [{ key: 'maxX', label: 'Range X', min: 200, max: 2400, step: 200, defaultVal: 1200 }],
        xRange: [5, 1200],
        xMaxKey: 'maxX',
        xLabel: 'x',
        yLabel: 'Count',
        evalCurve: primeCount,
        evalCurve2: (x) => (eq.id === 86 ? (2 * x) / Math.log(x) : Li(x)),
        curveLabels: ['Exact π(x)', eq.id === 86 ? '2x/ln(x)' : 'Li(x)'],
        evalScalar: (p) => ({ label: `π(${p.maxX}) / (x/ln x)`, value: `${primeCount(p.maxX)} / ${(p.maxX / Math.log(p.maxX)).toFixed(1)} = ${((primeCount(p.maxX) * Math.log(p.maxX)) / p.maxX).toFixed(4)}` }),
      };
    case 74:
      return {
        kind: 'curve',
        subtitle: 'Relativistic energy-momentum hyperbola E(p) = √((pc)² + (mc²)²)',
        params: [{ key: 'm', label: 'Rest mass m (c=1)', min: 0, max: 4, step: 0.25, defaultVal: 1.5 }],
        xRange: [-5, 5],
        xLabel: 'Momentum p',
        yLabel: 'Energy E(p)',
        evalCurve: (pVal, p) => Math.hypot(pVal, p.m),
        evalCurve2: (pVal) => Math.abs(pVal),
        curveLabels: ['Massive E(p)', 'Massless |p|c'],
      };
    case 84:
      return {
        kind: 'bar',
        subtitle: 'Counted partitions r₂(n) and the asymptotic formula for the same n (usually too small at this size)',
        params: [{ key: 'n', label: 'Even n', min: 10, max: 2000, step: 2, defaultVal: 210 }],
        evalBars: (p) => [
          { label: 'r₂(n) counted', value: goldbachCount(p.n, PRIME_CACHE.isPrime, PRIME_CACHE.primes), color: '#38bdf8' },
          { label: '𝔖(n)·n/(2 ln²n)', value: (singularSeries(p.n) * p.n) / (2 * Math.log(p.n) ** 2), color: '#facc15' },
        ],
        evalScalar: (p) => ({ label: '𝔖(n)', value: singularSeries(p.n).toFixed(5) }),
      };
    case 85:
      return {
        kind: 'curve',
        subtitle: '|S(α; N)| from the primes up to N: peaks at fractions a/q with small squarefree q',
        params: [{ key: 'N', label: 'N', min: 50, max: 600, step: 50, defaultVal: 200 }],
        xRange: [0, 1],
        xLabel: 'α',
        yLabel: '|S(α; N)|',
        evalCurve: (x, p) => {
          let re = 0, im = 0;
          for (const q of PRIME_CACHE.primes) {
            if (q > p.N) break;
            re += Math.log(q) * Math.cos(2 * Math.PI * x * q);
            im += Math.log(q) * Math.sin(2 * Math.PI * x * q);
          }
          return Math.hypot(re, im);
        },
      };
    case 87:
      return {
        kind: 'curve',
        subtitle: 'Decimal digits of the work: trying all 2^n assignments, against a polynomial n^k',
        params: [{ key: 'k', label: 'Exponent k', min: 1, max: 10, step: 1, defaultVal: 3 }],
        xRange: [1, 120],
        xLabel: 'Variables n',
        yLabel: 'log₁₀ steps',
        evalCurve: (n) => n * Math.log10(2),
        evalCurve2: (n, p) => p.k * Math.log10(n),
        curveLabels: ['2^n', 'n^k'],
      };
    case 88:
      return {
        kind: 'bar',
        subtitle: 'Share of satisfiable formulas by density α = m/n: 40 random formulas per bar, each solved',
        params: [{ key: 'n', label: 'Variables n', min: 10, max: 40, step: 5, defaultVal: 20 }],
        evalBars: (p) =>
          Array.from({ length: 11 }, (_, i) => {
            const alpha = 2 + i * 0.5;
            return { label: alpha.toFixed(1), value: satisfiableShare(p.n, alpha, 40), color: alpha < 4.267 ? '#4ade80' : '#f43f5e' };
          }),
      };
    case 89:
      return {
        kind: 'bar',
        subtitle: 'Conflicts this page’s CDCL solver needs to refute n + 1 pigeons in n holes',
        params: [{ key: 'n', label: 'Largest n', min: 2, max: 7, step: 1, defaultVal: 6 }],
        evalBars: (p) => Array.from({ length: p.n - 1 }, (_, i) => ({ label: `n=${i + 2}`, value: pigeonholeConflicts(i + 2).conflicts, color: '#f43f5e' })),
      };
    case 90:
      return {
        kind: 'curve',
        subtitle: 'Action density of the SU(2) instanton, g²s(r) = 48ρ⁴/(r² + ρ²)⁴. The total is 8π²/g² for each size ρ',
        params: [{ key: 'rho', label: 'Size ρ', min: 0.5, max: 2, step: 0.1, defaultVal: 1 }],
        xRange: [0, 4],
        xLabel: 'Distance r',
        yLabel: 'g² s(r)',
        evalCurve: (r, p) => (48 * p.rho ** 4) / (r * r + p.rho ** 2) ** 4,
        evalScalar: (p) => ({
          label: 'g²S up to r = 100 / 8π²',
          value: `${integrate((r) => (2 * Math.PI ** 2 * r ** 3 * 48 * p.rho ** 4) / (r * r + p.rho ** 2) ** 4, 0, 100, 20000).toFixed(4)} / ${(8 * Math.PI ** 2).toFixed(4)}`,
        }),
      };
    case 91:
      return {
        kind: 'curve',
        subtitle: 'Action of one SU(2) plaquette with rotation angle φ: β(1 − cos φ), and its continuum form βφ²/2',
        params: [{ key: 'beta', label: 'β = 4/g²', min: 0.5, max: 6, step: 0.5, defaultVal: 2 }],
        xRange: [0, 3.14],
        xLabel: 'φ',
        yLabel: 'Action',
        evalCurve: (x, p) => p.beta * (1 - Math.cos(x)),
        evalCurve2: (x, p) => (p.beta * x * x) / 2,
        curveLabels: ['β(1 − cos φ)', 'βφ²/2'],
      };
    case 92:
      return {
        kind: 'curve',
        subtitle: 'Model curves, not a simulation: area law e^(−σA) and perimeter law e^(−μP) for square loops R × R',
        params: [
          { key: 'sigma', label: 'String tension σ', min: 0.05, max: 0.8, step: 0.05, defaultVal: 0.25 },
          { key: 'mu', label: 'Perimeter constant μ', min: 0.05, max: 0.5, step: 0.05, defaultVal: 0.1 },
        ],
        xRange: [0, 6],
        xLabel: 'Side R',
        yLabel: 'W(R, R)',
        evalCurve: (r, p) => Math.exp(-p.sigma * r * r),
        evalCurve2: (r, p) => Math.exp(-p.mu * 4 * r),
        curveLabels: ['Area law', 'Perimeter law'],
        evalScalar: (p) => ({ label: 'Creutz ratio of the area law', value: `${p.sigma.toFixed(2)} (= σ)` }),
      };
    case 93:
      return {
        kind: 'curve',
        subtitle: 'Model, not a simulation: C(τ) = e^(−m₀τ) + B·e^(−2m₀τ). The effective mass falls to m₀',
        params: [
          { key: 'm0', label: 'Lowest mass m₀', min: 0.2, max: 2, step: 0.1, defaultVal: 0.8 },
          { key: 'B', label: 'Weight B of the excited state', min: 0, max: 3, step: 0.25, defaultVal: 1 },
        ],
        xRange: [0, 6],
        xLabel: 'τ',
        yLabel: 'm_eff(τ)',
        evalCurve: (t, p) => {
          const C = (x: number) => Math.exp(-p.m0 * x) + p.B * Math.exp(-2 * p.m0 * x);
          return Math.log(C(t) / C(t + 1));
        },
        evalCurve2: (_, p) => p.m0,
        curveLabels: ['m_eff(τ)', 'm₀'],
      };
    case 94:
    case 96: {
      const params: EqParamSpec[] = [{ key: 'd', label: 'Degree d', min: 1, max: 8, step: 1, defaultVal: 4 }];
      if (eq.id === 96) params.push({ key: 'n', label: 'Dimension n', min: 1, max: 4, step: 1, defaultVal: 3 });
      const middle = (p: Record<string, number>) => {
        const n = p.n ?? 2;
        const h = hodgeCompleteIntersection(n, [p.d]);
        return Array.from({ length: n + 1 }, (_, i) => h[n - i][i]);
      };
      return {
        kind: 'bar',
        subtitle: `Middle Hodge numbers h^(p,q) of a smooth hypersurface of degree d${eq.id === 94 ? ' in ℂℙ³ (a surface)' : ' and dimension n'}`,
        params,
        evalBars: (p) => middle(p).map((v, i) => ({ label: `h${(p.n ?? 2) - i},${i}`, value: v, color: '#38bdf8' })),
        evalScalar: (p) => ({ label: 'Middle Betti number', value: `${middle(p).join(' + ')} = ${middle(p).reduce((a, b) => a + b, 0)}` }),
      };
    }
    case 95:
    case 97:
      return {
        kind: 'bar',
        subtitle: 'Fermat surface of degree d: rational (1,1)-classes against all (1,1)-classes. For surfaces the conjecture is proved (Lefschetz)',
        params: [{ key: 'd', label: 'Degree d', min: 2, max: 8, step: 1, defaultVal: 5 }],
        evalBars: (p) => [
          { label: 'rational (1,1)', value: fermatHodgeAnalysis(2, p.d).totalHodgeTuples + 1, color: '#4ade80' },
          { label: 'h^(1,1)', value: hodgeCompleteIntersection(2, [p.d])[1][1], color: '#38bdf8' },
        ],
        evalScalar: (p) => ({ label: 'Shioda tuples + hyperplane class', value: `${fermatHodgeAnalysis(2, p.d).totalHodgeTuples} + 1` }),
      };
    case 98:
      return {
        kind: 'curve',
        subtitle: 'Schwarzschild solution (T = 0, Λ = 0): rate of a clock at rest at radius r, far clock = 1',
        params: [{ key: 'rs', label: 'Schwarzschild radius r_s = 2GM/c²', min: 0.5, max: 3, step: 0.25, defaultVal: 1 }],
        xRange: [0, 12],
        xLabel: 'r',
        yLabel: 'dτ/dt',
        evalCurve: (r, p) => (r < p.rs ? NaN : Math.sqrt(1 - p.rs / r)),
        evalCurve2: () => 1,
        curveLabels: ['√(1 − r_s/r)', 'far away'],
        evalScalar: (p) => ({ label: 'Light circles at r = 3r_s/2', value: (1.5 * p.rs).toFixed(3) }),
      };
    case 99:
      return {
        kind: 'bar',
        subtitle: 'Riemann–Roch: ∂̄ on a line bundle of degree d over a Riemann surface of genus g has index d + 1 − g',
        params: [
          { key: 'd', label: 'Degree d', min: -5, max: 10, step: 1, defaultVal: 4 },
          { key: 'g', label: 'Genus g', min: 0, max: 6, step: 1, defaultVal: 2 },
        ],
        evalBars: (p) => [
          { label: '∫ c₁(L)', value: p.d, color: '#38bdf8' },
          { label: '∫ c₁(TM)/2', value: 1 - p.g, color: '#a855f7' },
          { label: 'index', value: p.d + 1 - p.g, color: '#4ade80' },
        ],
      };
    case 100:
      return {
        kind: 'elliptic-curve',
        subtitle: 'Real points of E: y² = x³ + ax + b. The rank is not computed here',
        params: [
          { key: 'a', label: 'Coefficient a', min: -4, max: 3, step: 0.25, defaultVal: -2 },
          { key: 'b', label: 'Coefficient b', min: -3, max: 4, step: 0.25, defaultVal: 1 },
        ],
        evalScalar: (p) => {
          const disc = -16 * (4 * p.a ** 3 + 27 * p.b ** 2);
          return { label: 'Discriminant Δ', value: disc === 0 ? '0 (singular, not an elliptic curve)' : `${disc.toFixed(2)} (smooth)` };
        },
      };
    default:
      throw new Error(`No visual for equation ${eq.id}`);
  }
}

/** Equations share parameter names with other ranges, so each one starts with sliders of its own. */
export function EquationVisualizer({ eq }: { eq: EquationEntry }) {
  return <VisualExplorer key={eq.id} eq={eq} />;
}

function VisualExplorer({ eq }: { eq: EquationEntry }) {
  const spec = useMemo(() => getEquationVisualSpec(eq), [eq]);
  const [vals, setVals] = useState<Record<string, number>>(() => Object.fromEntries(spec.params.map((p) => [p.key, p.defaultVal])));
  const [hoverInfo, setHoverInfo] = useState<string>('');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const moves = spec.kind === 'wave-anim' || spec.geomType === 'polyhedron';
  const [playing, setPlaying] = useState(motionAllowed);
  const frameRef = useRef(0); // kept while paused

  const scalar = useMemo(() => spec.evalScalar?.(vals) ?? null, [spec, vals]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;

    const W = c.width, H = c.height;
    let raf = 0;

    const render = () => {
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = '#070b13';
      ctx.fillRect(0, 0, W, H);

      if (spec.kind === 'curve' && spec.evalCurve && spec.xRange) {
        const [x0, x1] = [spec.xRange[0], spec.xMaxKey ? vals[spec.xMaxKey] : spec.xRange[1]];
        const padL = 44, padR = 14, padT = 18, padB = 24;
        const pw = W - padL - padR, ph = H - padT - padB;
        const N = 160;
        const p1: [number, number][] = [];
        const p2: [number, number][] = [];
        let yMin = Infinity, yMax = -Infinity;
        for (let i = 0; i <= N; i++) {
          const x = x0 + (i / N) * (x1 - x0);
          const y = spec.evalCurve(x, vals);
          p1.push([x, y]);
          if (Number.isFinite(y)) { yMin = Math.min(yMin, y); yMax = Math.max(yMax, y); }
          if (spec.evalCurve2) {
            const y2 = spec.evalCurve2(x, vals);
            p2.push([x, y2]);
            if (Number.isFinite(y2)) { yMin = Math.min(yMin, y2); yMax = Math.max(yMax, y2); }
          }
        }
        if (!isFinite(yMin)) { yMin = -1; yMax = 1; }
        [yMin, yMax] = readableInterval([yMin, yMax]);
        const pyPad = (yMax - yMin) * 0.1; yMin -= pyPad; yMax += pyPad;
        const toX = (x: number) => padL + ((x - x0) / (x1 - x0)) * pw;
        const toY = (y: number) => padT + ph - ((y - yMin) / (yMax - yMin)) * ph;

        ctx.strokeStyle = 'rgba(148,163,184,0.16)';
        ctx.font = '10px ui-monospace, monospace';
        ctx.fillStyle = '#94a3b8';
        for (let i = 0; i <= 3; i++) {
          const py = padT + (i / 3) * ph;
          ctx.beginPath(); ctx.moveTo(padL, py); ctx.lineTo(padL + pw, py); ctx.stroke();
          ctx.textAlign = 'right';
          ctx.fillText(formatTick(yMax - (i / 3) * (yMax - yMin), yMax - yMin, 6), padL - 5, py + 3);
        }
        if (yMin < 0 && yMax > 0) {
          ctx.strokeStyle = 'rgba(226,232,240,0.35)';
          ctx.beginPath(); ctx.moveTo(padL, toY(0)); ctx.lineTo(padL + pw, toY(0)); ctx.stroke();
        }
        // A value that is not finite interrupts the line.
        const trace = (pts: [number, number][]) => {
          let open = false;
          ctx.beginPath();
          for (const [x, y] of pts) {
            if (!Number.isFinite(y)) { open = false; continue; }
            if (open) ctx.lineTo(toX(x), toY(y)); else ctx.moveTo(toX(x), toY(y));
            open = true;
          }
        };
        if (p1.length > 1) {
          trace(p1);
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 2.2;
          ctx.stroke();
        }
        if (p2.length > 1) {
          ctx.save();
          ctx.setLineDash([5, 4]);
          trace(p2);
          ctx.strokeStyle = '#f97316';
          ctx.lineWidth = 1.8;
          ctx.stroke();
          ctx.restore();
        }
        ctx.fillStyle = '#94a3b8';
        ctx.textAlign = 'left'; ctx.fillText(x0.toFixed(2), padL, H - 8);
        ctx.textAlign = 'right'; ctx.fillText(x1.toFixed(2), padL + pw, H - 8);
        ctx.textAlign = 'center'; ctx.fillText(spec.xLabel ?? 'x', padL + pw / 2, H - 8);
        if (spec.curveLabels) {
          ctx.textAlign = 'left';
          ctx.fillStyle = '#38bdf8'; ctx.fillText(`— ${spec.curveLabels[0]}`, padL + 4, 12);
          if (spec.curveLabels[1]) { ctx.fillStyle = '#f97316'; ctx.fillText(`-- ${spec.curveLabels[1]}`, padL + 170, 12); }
        } else if (spec.yLabel) {
          ctx.textAlign = 'left';
          ctx.fillText(`↑ ${spec.yLabel}`, padL + 4, 12);
        }
      } else if (spec.kind === 'bar' && spec.evalBars) {
        const bars = spec.evalBars(vals);
        const top = Math.max(0, ...bars.map((b) => b.value)), bottom = Math.min(0, ...bars.map((b) => b.value));
        const range = top - bottom || 1;
        const padL = 20, padR = 20, padT = 20, padB = 26;
        const bw = (W - padL - padR) / Math.max(1, bars.length);
        ctx.font = '10px ui-monospace, monospace';
        bars.forEach((b, i) => {
          const plotH = H - padT - padB;
          const bh = (Math.abs(b.value) / range) * plotH;
          const x = padL + i * bw + 4;
          const y = padT + ((top - Math.max(0, b.value)) / range) * plotH;
          ctx.fillStyle = b.color ?? '#38bdf8';
          ctx.fillRect(x, y, Math.max(6, bw - 8), bh);
          ctx.fillStyle = '#cbd5e1';
          ctx.textAlign = 'center';
          ctx.fillText(b.label, x + (bw - 8) / 2, H - 8);
          if (bw > 26) ctx.fillText(Number.isInteger(b.value) ? String(b.value) : b.value.toFixed(3), x + (bw - 8) / 2, y - 4);
        });
      } else if (spec.kind === 'unit-circle') {
        const cx = W / 2, cy = H / 2, R = Math.min(W, H) * 0.36;
        const rad = ((vals.theta ?? vals.alpha + vals.beta) * Math.PI) / 180;
        const nRad = rad * (vals.n ?? 1);
        ctx.strokeStyle = 'rgba(148,163,184,0.22)';
        ctx.beginPath();
        ctx.moveTo(cx - R - 20, cy); ctx.lineTo(cx + R + 20, cy);
        ctx.moveTo(cx, cy - R - 16); ctx.lineTo(cx, cy + R + 16);
        ctx.stroke();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();

        const px = cx + R * Math.cos(nRad), py = cy - R * Math.sin(nRad);
        // Cosine & Sine legs
        ctx.strokeStyle = '#4ade80'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(px, cy); ctx.stroke();
        ctx.strokeStyle = '#f43f5e';
        ctx.beginPath(); ctx.moveTo(px, cy); ctx.lineTo(px, py); ctx.stroke();
        // Phasor arrow
        ctx.strokeStyle = '#facc15'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(px, py); ctx.stroke();
        ctx.fillStyle = '#facc15';
        ctx.beginPath(); ctx.arc(px, py, 5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#e2e8f0'; ctx.font = '11px ui-monospace, monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`cos=${Math.cos(nRad).toFixed(2)}`, 12, 18);
        ctx.fillText(`sin=${Math.sin(nRad).toFixed(2)}`, 12, 34);
      } else if (spec.kind === 'geometry') {
        const cx = W / 2, cy = H / 2;
        // One scale for both directions, fixed by the slider ranges, so that sizes can be compared.
        const path = (pts: [number, number][], fill: string, stroke: string) => {
          ctx.fillStyle = fill;
          ctx.strokeStyle = stroke; ctx.lineWidth = 2;
          ctx.beginPath();
          pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
          ctx.closePath(); ctx.fill(); ctx.stroke();
        };
        const maxOf = (key: string) => spec.params.find((q) => q.key === key)?.max ?? 1;
        if (spec.geomType === 'rect') {
          const u = (H - 24) / maxOf('h');
          const x = (vals.w * u) / 2, y = (vals.h * u) / 2;
          path([[cx - x, cy - y], [cx + x, cy - y], [cx + x, cy + y], [cx - x, cy + y]], 'rgba(56,189,248,0.2)', '#38bdf8');
        } else if (spec.geomType === 'box') {
          const u = (H - 24) / 15; // edges up to 10, width drawn obliquely at half length
          const l = vals.l * u, h = vals.h * u, o = (vals.w * u) / 2;
          const x = cx - (l + o) / 2, y = cy + (h + o) / 2;
          path([[x, y], [x + l, y], [x + l, y - h], [x, y - h]], 'rgba(56,189,248,0.2)', '#38bdf8');
          path([[x, y - h], [x + o, y - h - o], [x + l + o, y - h - o], [x + l, y - h]], 'rgba(56,189,248,0.1)', '#38bdf8');
          path([[x + l, y], [x + l + o, y - o], [x + l + o, y - h - o], [x + l, y - h]], 'rgba(56,189,248,0.1)', '#38bdf8');
        } else if (spec.geomType === 'triangle' || spec.geomType === 'pythag') {
          const right = spec.geomType === 'pythag';
          const u = (H - 24) / maxOf(right ? 'b' : 'h');
          const w = (right ? vals.a : vals.b) * u, h = (right ? vals.b : vals.h) * u;
          const x = cx - w / 2, y = cy + h / 2;
          if (!right) path([[x, y], [x + w, y], [x + w, y - h], [x, y - h]], 'transparent', 'rgba(148,163,184,0.4)');
          path([[x, y], [x + w, y], [right ? x : cx, y - h]], 'rgba(168,85,247,0.22)', '#c084fc');
        } else if (spec.geomType === 'circle' || spec.geomType === 'sphere') {
          const placed = vals.k !== undefined;
          const u = placed ? (H - 12) / 16 : (H - 24) / (2 * maxOf('r'));
          const mx = cx + (placed ? vals.h * u : 0), my = cy - (placed ? vals.k * u : 0), r = vals.r * u;
          if (placed) {
            ctx.strokeStyle = 'rgba(148,163,184,0.3)';
            ctx.beginPath(); ctx.moveTo(0, cy); ctx.lineTo(W, cy); ctx.moveTo(cx, 0); ctx.lineTo(cx, H); ctx.stroke();
          }
          ctx.fillStyle = 'rgba(56,189,248,0.18)';
          ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(mx, my, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          if (spec.geomType === 'sphere') {
            ctx.strokeStyle = 'rgba(125,211,252,0.5)';
            ctx.beginPath(); ctx.ellipse(mx, my, r, r * 0.35, 0, 0, Math.PI * 2); ctx.stroke();
          }
          ctx.strokeStyle = '#facc15';
          ctx.beginPath(); ctx.moveTo(mx, my); ctx.lineTo(mx + r, my); ctx.stroke();
        } else if (spec.geomType === 'points') {
          const u = (H - 24) / 8;
          const at = (x: number, y: number): [number, number] => [cx + x * u, cy - y * u];
          const p = at(vals.x1, vals.y1), q = at(vals.x2, vals.y2), corner = at(vals.x2, vals.y1);
          path([p, corner, q], 'rgba(56,189,248,0.12)', 'rgba(148,163,184,0.6)');
          ctx.strokeStyle = '#facc15'; ctx.lineWidth = 2.5;
          ctx.beginPath(); ctx.moveTo(...p); ctx.lineTo(...q); ctx.stroke();
          ctx.fillStyle = '#facc15';
          for (const [x, y] of [p, q]) { ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill(); }
        } else if (spec.geomType === 'cosine-tri') {
          const ang = (vals.C * Math.PI) / 180;
          const u = (H - 24) / maxOf('b');
          const x2 = vals.b * u * Math.cos(ang), h = vals.b * u * Math.sin(ang), a = vals.a * u;
          const x0 = cx - (Math.min(0, x2) + Math.max(a, x2)) / 2, y0 = cy + h / 2;
          path([[x0, y0], [x0 + a, y0], [x0 + x2, y0 - h]], 'rgba(74,222,128,0.18)', '#4ade80');
        } else if (spec.geomType === 'polyhedron') {
          const ang = frameRef.current * 0.025;
          const solid = Math.round(vals.solid ?? 1);
          const verts: [number, number, number][] =
            solid === 0
              ? [[1,1,1],[1,-1,-1],[-1,1,-1],[-1,-1,1]]
              : solid === 1
              ? [[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]]
              : [[1.3,0,0],[-1.3,0,0],[0,1.3,0],[0,-1.3,0],[0,0,1.3],[0,0,-1.3]];
          const edges: [number, number][] =
            solid === 0
              ? [[0,1],[0,2],[0,3],[1,2],[1,3],[2,3]]
              : solid === 1
              ? [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]]
              : [[0,2],[0,3],[0,4],[0,5],[1,2],[1,3],[1,4],[1,5],[2,4],[4,3],[3,5],[5,2]];
          const proj = ([x, y, z]: [number, number, number]): [number, number] => {
            const x1 = x * Math.cos(ang) - z * Math.sin(ang);
            const z1 = x * Math.sin(ang) + z * Math.cos(ang);
            const y2 = y * Math.cos(0.4) - z1 * Math.sin(0.4);
            return [cx + x1 * 48, cy - y2 * 48];
          };
          ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2;
          for (const [i, j] of edges) {
            const [x1, y1] = proj(verts[i]), [x2, y2] = proj(verts[j]);
            ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
          }
        }
      } else if (spec.kind === 'matrix2d') {
        const cx = W / 2, cy = H / 2, sc = 36;
        ctx.strokeStyle = 'rgba(148,163,184,0.18)';
        ctx.beginPath(); ctx.moveTo(0, cy); ctx.lineTo(W, cy); ctx.moveTo(cx, 0); ctx.lineTo(cx, H); ctx.stroke();
        // Unit circle
        ctx.strokeStyle = 'rgba(148,163,184,0.45)';
        ctx.beginPath(); ctx.arc(cx, cy, sc, 0, Math.PI * 2); ctx.stroke();
        // Transformed ellipse A * (cos t, sin t)
        const a = vals.a ?? 1.5, b = vals.b ?? 0.5, cc = vals.c ?? 0.25, d = vals.d ?? 1;
        ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2.2;
        ctx.beginPath();
        for (let i = 0; i <= 64; i++) {
          const t = (i / 64) * Math.PI * 2;
          const ux = Math.cos(t), uy = Math.sin(t);
          const tx = a * ux + b * uy, ty = cc * ux + d * uy;
          const px = cx + tx * sc, py = cy - ty * sc;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.stroke();
        // Yellow: real eigen-directions (53) or the half-axes of the ellipse (55)
        ctx.strokeStyle = '#facc15'; ctx.lineWidth = 1.6;
        const axis = (x: number, y: number) => { ctx.beginPath(); ctx.moveTo(cx - x * sc, cy + y * sc); ctx.lineTo(cx + x * sc, cy - y * sc); ctx.stroke(); };
        if (eq.id === 53) {
          for (const l of eigenvalues(vals).real ?? []) {
            // (A - l) v = 0: v is orthogonal to a nonzero row of A - l
            const [r1, r2] = Math.hypot(a - l, b) >= Math.hypot(cc, d - l) ? [a - l, b] : [cc, d - l];
            const len = Math.hypot(r1, r2);
            if (len > 1e-9) axis((-r2 / len) * 6, (r1 / len) * 6);
          }
        } else if (eq.id === 55) {
          const angle = 0.5 * Math.atan2(2 * (a * cc + b * d), a * a + b * b - cc * cc - d * d);
          const [s1, s2] = singularValues(vals);
          axis(s1 * Math.cos(angle), s1 * Math.sin(angle));
          axis(-s2 * Math.sin(angle), s2 * Math.cos(angle));
        }
        // Basis vectors A e1, A e2
        ctx.strokeStyle = '#4ade80'; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + a * sc, cy - cc * sc); ctx.stroke();
        ctx.strokeStyle = '#f43f5e'; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + b * sc, cy - d * sc); ctx.stroke();
      } else if (spec.kind === 'wave-anim') {
        const t = frameRef.current * 0.04;
        if (spec.animType === 'heat') {
          const alpha = vals.alpha ?? 0.6;
          const tau = (t * 0.25) % 1.5;
          ctx.strokeStyle = '#f97316'; ctx.lineWidth = 2.5;
          ctx.beginPath();
          for (let i = 0; i <= 120; i++) {
            const x = -3 + (i / 120) * 6;
            const u = Math.sqrt(0.25 / (0.25 + 4 * alpha * tau)) * Math.exp(-(x * x) / (0.25 + 4 * alpha * tau));
            const px = (i / 120) * W, py = H - 20 - u * (H - 40);
            if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
          ctx.stroke();
        } else if (spec.animType === 'wave') {
          const mode = vals.mode ?? 2, cSpd = vals.c ?? 1.5;
          ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2.4;
          ctx.beginPath();
          for (let i = 0; i <= 120; i++) {
            const x = i / 120;
            const y = Math.sin(mode * Math.PI * x) * Math.cos(mode * Math.PI * cSpd * t * 0.2);
            const px = x * W, py = H / 2 - y * (H * 0.36);
            if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
          ctx.stroke();
        } else if (spec.animType === 'quantum') {
          // psi(x, t) of a free packet (hbar = m = 1) starting at x = -4, in slow motion
          const sx = vals.sx ?? 0.6, k0 = vals.k0 ?? 4;
          const time = (t * 0.25) % (8 / k0);
          const q = time / (2 * sx * sx);
          const norm = 1 / Math.sqrt(Math.sqrt(1 + q * q));
          const pts = Array.from({ length: 401 }, (_, i) => {
            const x = -6 + (i / 400) * 12, y = x + 4 - k0 * time;
            const env = norm * Math.exp(-(y * y) / (4 * sx * sx * (1 + q * q)));
            const phase = k0 * (x + 4) - (k0 * k0 * time) / 2 + (y * y * q) / (4 * sx * sx * (1 + q * q)) - Math.atan(q) / 2;
            return { px: (i / 400) * W, re: env * Math.cos(phase), density: env * env };
          });
          const base = H / 2;
          ctx.fillStyle = 'rgba(56,189,248,0.35)';
          ctx.beginPath(); ctx.moveTo(0, base);
          for (const pt of pts) ctx.lineTo(pt.px, base - pt.density * H * 0.42);
          ctx.lineTo(W, base); ctx.closePath(); ctx.fill();
          ctx.strokeStyle = '#a855f7'; ctx.lineWidth = 1.4;
          ctx.beginPath();
          pts.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.px, base - pt.re * H * 0.42) : ctx.lineTo(pt.px, base - pt.re * H * 0.42)));
          ctx.stroke();
        } else if (spec.animType === 'em') {
          const k = vals.k ?? 2;
          // E is drawn upright, B obliquely: the plane perpendicular to it.
          for (const [color, dx, dy] of [['#38bdf8', 0, -60], ['#f43f5e', 26, 26]] as const) {
            ctx.strokeStyle = color; ctx.lineWidth = 1;
            const at = (i: number): [number, number, number] => {
              const v = Math.sin((k * i * 2 * Math.PI) / 120 - t * 2);
              return [(i / 120) * W, v * dx, v * dy];
            };
            for (let i = 0; i <= 120; i += 3) {
              const [x, ox, oy] = at(i);
              ctx.beginPath(); ctx.moveTo(x, H / 2); ctx.lineTo(x + ox, H / 2 + oy); ctx.stroke();
            }
            ctx.lineWidth = 2;
            ctx.beginPath();
            for (let i = 0; i <= 120; i++) {
              const [x, ox, oy] = at(i);
              if (i === 0) ctx.moveTo(x + ox, H / 2 + oy); else ctx.lineTo(x + ox, H / 2 + oy);
            }
            ctx.stroke();
          }
        } else {
          const amp = vals.amp ?? 1.5, nu = vals.nu ?? 0.1;
          const speed = amp * Math.exp(-2 * nu * (t % 10));
          const u0 = H / (2 * Math.PI);
          ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 1.4;
          for (let gx = 0; gx < 30; gx++) {
            for (let gy = 0; gy < 12; gy++) {
              const px = ((gx + 0.5) / 30) * W, py = ((gy + 0.5) / 12) * H;
              const x = px / u0, y = (H - py) / u0;
              const vx = speed * Math.sin(x) * Math.cos(y), vy = -speed * Math.cos(x) * Math.sin(y);
              ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + vx * 6, py - vy * 6); ctx.stroke();
              ctx.fillStyle = '#7dd3fc'; ctx.fillRect(px + vx * 6 - 1, py - vy * 6 - 1, 2, 2);
            }
          }
        }
      } else if (spec.kind === 'elliptic-curve') {
        const a = vals.a ?? -2, b = vals.b ?? 1;
        const cx = W / 2, cy = H / 2, sc = 40;
        ctx.strokeStyle = 'rgba(148,163,184,0.2)';
        ctx.beginPath(); ctx.moveTo(0, cy); ctx.lineTo(W, cy); ctx.moveTo(cx, 0); ctx.lineTo(cx, H); ctx.stroke();
        ctx.fillStyle = '#38bdf8';
        for (let px = 0; px < W; px += 1.5) {
          const x = (px - cx) / sc;
          const rhs = x * x * x + a * x + b;
          if (rhs >= 0) {
            const y = Math.sqrt(rhs);
            ctx.fillRect(px, cy - y * sc - 1, 2, 2);
            ctx.fillRect(px, cy + y * sc - 1, 2, 2);
          }
        }
      }
      if (moves && playing) {
        frameRef.current++;
        raf = requestAnimationFrame(render);
      }
    };

    render();
    return () => cancelAnimationFrame(raf);
  }, [spec, vals, eq.id, moves, playing]);

  return (
    <div className="inspector-section">
      <h3>Interactive Visual Explorer</h3>
      <p className="muted" style={{ marginBottom: 8 }}>{spec.subtitle}</p>
      {spec.params.map((p) => (
        <label key={p.key} className="eq-slider-label">
          <span>{p.label}: <strong>{vals[p.key]}</strong></span>
          <input
            type="range"
            min={p.min}
            max={p.max}
            step={p.step}
            value={vals[p.key]}
            onChange={(e) => setVals((prev) => ({ ...prev, [p.key]: parseFloat(e.target.value) }))}
          />
        </label>
      ))}
      {scalar && (
        <div className="scalar-readout">
          <span>{scalar.label}</span>
          <code>{scalar.value}</code>
        </div>
      )}
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={spec.subtitle}
        width={410}
        height={175}
        className="atlas-plot-canvas"
        onMouseMove={(e) => {
          if (spec.kind === 'curve' && spec.evalCurve && spec.xRange) {
            const rect = e.currentTarget.getBoundingClientRect();
            // The canvas is stretched to the width of the panel, and its borders of 44 and 14 with it.
            const px = ((e.clientX - rect.left) / Math.max(1, rect.width)) * e.currentTarget.width;
            const f = Math.max(0, Math.min(1, (px - 44) / (e.currentTarget.width - 58)));
            const x = spec.xRange[0] + f * ((spec.xMaxKey ? vals[spec.xMaxKey] : spec.xRange[1]) - spec.xRange[0]);
            const y = spec.evalCurve(x, vals);
            setHoverInfo(`x = ${x.toFixed(3)}  →  y ${Number.isFinite(y) ? `= ${y.toFixed(4)}` : 'not defined'}`);
          }
        }}
        onMouseLeave={() => setHoverInfo('')}
      />
      {moves && <button style={{ marginTop: 6 }} onClick={() => setPlaying((v) => !v)}>{playing ? 'Pause' : 'Play'}</button>}
      {hoverInfo && <div className="hover-readout" style={{ marginTop: 4 }}>{hoverInfo}</div>}
    </div>
  );
}
