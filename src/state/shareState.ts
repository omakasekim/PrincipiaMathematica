import type { LabId } from '../engines/types';
import { DEFAULT_VORTEX_PARAMS, type VortexParams } from '../engines/vortexBlowup';
import { DEFAULT_ZETA_PARAMS, type ZetaParams } from '../engines/zetaZero';
import { DEFAULT_GOLDBACH_PARAMS, type GoldbachParams } from '../engines/goldbachSieves';
import { DEFAULT_SAT_PARAMS, type SatParams } from '../engines/pVsNpWitness';
import { DEFAULT_YANGMILLS_PARAMS, type YangMillsParams } from '../engines/yangMillsGap';
import { DEFAULT_HODGE_PARAMS, type HodgeParams } from '../engines/hodgeCycles';

export interface AllParams {
  VortexBlowup: VortexParams;
  ZetaZero: ZetaParams;
  GoldbachSieves: GoldbachParams;
  PvsNPWitness: SatParams;
  YangMillsGap: YangMillsParams;
  HodgeCycles: HodgeParams;
}

export const DEFAULT_ALL: AllParams = {
  VortexBlowup: DEFAULT_VORTEX_PARAMS,
  ZetaZero: DEFAULT_ZETA_PARAMS,
  GoldbachSieves: DEFAULT_GOLDBACH_PARAMS,
  PvsNPWitness: DEFAULT_SAT_PARAMS,
  YangMillsGap: DEFAULT_YANGMILLS_PARAMS,
  HodgeCycles: DEFAULT_HODGE_PARAMS,
};

export const LAB_IDS = Object.keys(DEFAULT_ALL) as LabId[];

/** Number of entries in the equation atlas (ids 1 to 100); checked against the data in the tests. */
export const ATLAS_SIZE = 100;

type Rule =
  | { kind: 'range'; min: number; max: number; integer?: boolean }
  | { kind: 'enum'; values: readonly (string | number)[] }
  | { kind: 'pattern'; re: RegExp };

const range = (min: number, max: number, integer = false): Rule => ({ kind: 'range', min, max, integer });
const oneOf = (...values: (string | number)[]): Rule => ({ kind: 'enum', values });

/** Largest lattice the solver takes in this dimension. */
export const maxLattice = (dim: YangMillsParams['dim']): number => (dim === 4 ? 5 : 7);

/**
 * What a shared link may set, per lab. The ranges are the UI's slider and preset ranges, and the
 * solver's own limits for the parameters that have no control. So a crafted link cannot ask the
 * worker for a sieve of ten billion entries or a lab that does not exist, and the parameters shown
 * and exported are always the ones the solver used.
 */
const RULES: { [L in LabId]: Record<keyof AllParams[L], Rule> } = {
  VortexBlowup: {
    gridN: oneOf(16, 24, 32), viscosity: range(0, 0.1), amplitude: range(0.1, 4), tEnd: range(0.3, 2.5),
    cfl: range(0.05, 1), preset: oneOf('taylor-green', 'anti-parallel', 'dipole'),
  },
  ZetaZero: { tMin: range(6, 200), tMax: range(16, 260), samples: range(200, 3000, true), gueCount: range(30, 180, true) },
  GoldbachSieves: { nMax: range(1000, 80000, true), circleN: range(200, 4000, true), arcSamples: range(120, 800, true) },
  PvsNPWitness: {
    k: oneOf(2, 3, 4), numVars: range(14, 50, true), trialsPerAlpha: range(6, 30, true), alphaMin: range(0.1, 10),
    alphaMax: range(0.2, 12), alphaSteps: range(5, 25, true), mode: oneOf('ksat', 'xorsat'), seed: range(0, 2 ** 32 - 1, true),
  },
  YangMillsGap: {
    dim: oneOf(2, 3, 4), latticeL: range(3, 7, true), betaMin: range(0.05, 10), betaMax: range(0.1, 12),
    betaSteps: range(4, 12, true), thermSweeps: range(0, 60, true), measSweeps: range(6, 30, true), seed: range(0, 2 ** 32 - 1, true),
  },
  HodgeCycles: {
    mode: oneOf('hypersurface', 'complete-intersection', 'product'), dim: range(1, 4, true), degree: range(1, 8, true),
    ciDegrees: { kind: 'pattern', re: /^\s*\d{1,2}(\s*,\s*\d{1,2}){0,5}\s*$/ },
    prodD1: range(2, 5, true), prodD2: range(2, 5, true), prodDim1: range(1, 2, true), prodDim2: range(1, 2, true),
  },
};

function accept(rule: Rule, value: unknown): boolean {
  if (rule.kind === 'enum') return rule.values.includes(value as string | number);
  if (rule.kind === 'pattern') return typeof value === 'string' && rule.re.test(value);
  return typeof value === 'number' && Number.isFinite(value) && value >= rule.min && value <= rule.max
    && (!rule.integer || Number.isInteger(value));
}

/** Keeps only the parameters the lab knows, each within its range; anything else keeps the default. */
export function sanitizeParams<L extends LabId>(lab: L, raw: unknown): AllParams[L] {
  const out = { ...DEFAULT_ALL[lab] } as AllParams[L];
  if (!raw || typeof raw !== 'object') return out;
  const rules = RULES[lab] as Record<string, Rule>;
  for (const key of Object.keys(rules)) {
    const value = (raw as Record<string, unknown>)[key];
    if (accept(rules[key], value)) (out as unknown as Record<string, unknown>)[key] = value;
  }
  if (lab === 'YangMillsGap') {
    const p = out as YangMillsParams;
    p.latticeL = Math.min(p.latticeL, maxLattice(p.dim));
  }
  if (lab === 'GoldbachSieves') {
    const p = out as GoldbachParams;
    p.nMax -= p.nMax % 2;
  }
  const lo = { ZetaZero: ['tMin', 'tMax'], PvsNPWitness: ['alphaMin', 'alphaMax'], YangMillsGap: ['betaMin', 'betaMax'] } as Record<string, [string, string]>;
  const pair = lo[lab];
  if (pair) {
    const o = out as unknown as Record<string, number>;
    const d = DEFAULT_ALL[lab] as unknown as Record<string, number>;
    const gap = lab === 'ZetaZero' ? 5 : 0; // the shortest window the solver takes
    if (!(o[pair[0]] < o[pair[1]] && o[pair[0]] + gap <= o[pair[1]])) { o[pair[0]] = d[pair[0]]; o[pair[1]] = d[pair[1]]; }
  }
  return out;
}

export interface ShareState {
  viewMode?: 'labs' | 'atlas';
  selectedEqId?: number;
  pinnedEqIds?: number[];
  lab?: LabId;
  params?: AllParams[LabId];
}

const isEqId = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= ATLAS_SIZE;

/** The value for `?state=`; characters outside ASCII are escaped, because btoa cannot encode them. */
export function encodeShareState(state: ShareState): string {
  return btoa(JSON.stringify(state).replace(/[\u0080-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`));
}

/** Decodes a `?state=` value. Malformed input yields `{}`; unknown fields and out-of-range values are dropped. */
export function parseShareState(encoded: string | null): ShareState {
  if (!encoded || encoded.length > 8192) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(atob(encoded));
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== 'object') return {};
  const p = parsed as Record<string, unknown>;
  const out: ShareState = {};
  if (p.viewMode === 'labs' || p.viewMode === 'atlas') out.viewMode = p.viewMode;
  if (isEqId(p.selectedEqId)) out.selectedEqId = p.selectedEqId;
  if (Array.isArray(p.pinnedEqIds)) out.pinnedEqIds = [...new Set(p.pinnedEqIds.filter(isEqId))];
  if (LAB_IDS.includes(p.lab as LabId)) {
    out.lab = p.lab as LabId;
    out.params = sanitizeParams(out.lab, p.params);
  }
  return out;
}
