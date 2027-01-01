import { canvasText, newContainer, nextFrame, type FakeElement } from './dom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EquationVisualizer } from '../src/components/EquationVisuals';
import { LabVisualizer } from '../src/components/LabVisualizer';
import { ViewportCanvas } from '../src/components/ViewportCanvas';
import { EQUATION_ATLAS } from '../src/data/equationAtlas';
import { DEFAULT_VORTEX_PARAMS, runVortexBlowup } from '../src/engines/vortexBlowup';
import { DEFAULT_SAT_PARAMS, runPvsNPWitness } from '../src/engines/pVsNpWitness';
import { runZetaZero } from '../src/engines/zetaZero';
import { DEFAULT_HODGE_PARAMS, runHodgeCycles } from '../src/engines/hodgeCycles';

/** Mounts a component; `show` renders it again with other props. */
function mount(node: React.ReactNode) {
  const box = newContainer();
  const root = createRoot(box as never);
  const show = (next: React.ReactNode) => act(() => root.render(next));
  show(node);
  return { box, show, unmount: () => act(() => root.unmount()) };
}

const click = (e: FakeElement) => act(() => { e.dispatch('click'); });
/** Moves a slider, a text field or a selection to a value. */
const enter = (e: FakeElement, value: string | number) => act(() => e.enter(String(value)));

describe('Hodge diamond', () => {
  const view = (dim: number) => <ViewportCanvas {...runHodgeCycles({ ...DEFAULT_HODGE_PARAMS, dim, degree: 4 })} />;

  it('survives a change to a variety of lower dimension', () => {
    const { box, show } = mount(view(4));
    expect(box.textContent).toContain('Selected: h^(2,2) = 142');
    show(view(1)); // a plane quartic, genus 3
    expect(box.textContent).toContain('Selected: h^(1,0) = 3');
  });

  it('selects an entry that exists after a click on an outer entry', () => {
    const { box, show } = mount(view(3));
    const corner = box.all((e) => e.getAttribute('title') === 'h^{3,0} = 0')[0];
    click(corner);
    expect(box.textContent).toContain('Selected: h^(3,0) = 0');
    show(view(2));
    expect(box.textContent).toContain('Selected: h^(1,1) = 20');
  });
});

describe('equation visuals on the page', () => {
  const visual = (id: number) => <EquationVisualizer eq={EQUATION_ATLAS[id - 1]} />;
  const everDrawn = (box: FakeElement) => box.find('canvas').getContext().calls.filter((c) => c.name === 'fillText').map((c) => String(c.args[0]));

  it('a new equation never starts with the slider values of the last one', () => {
    // Both have a slider n: #12 starts at 25, while row 25 of Pascal's triangle is out of range for #24.
    const pascal = mount(visual(12));
    pascal.show(visual(24));
    expect(everDrawn(pascal.box)).toContain('8');
    expect(everDrawn(pascal.box)).not.toContain('25');
    // #88 starts with n = 20 variables. Twenty pigeonholes stopped the page for many seconds.
    const pigeons = mount(visual(88));
    pigeons.show(visual(89));
    expect(everDrawn(pigeons.box)).toContain('n=6');
    expect(everDrawn(pigeons.box)).not.toContain('n=20');
  }, 60_000);
});

describe('mouse on charts', () => {
  it('the readout of an atlas curve fits the cursor at every width', () => {
    const { box } = mount(<EquationVisualizer eq={EQUATION_ATLAS[9]} />); // d = 12 t on [0, 10]
    const canvas = box.find('canvas');
    for (const width of [410, 820, 300]) {
      canvas.rect = { left: 0, top: 0, width, height: 175 };
      const at = (share: number) => {
        act(() => { canvas.dispatch('mousemove', { clientX: (width * (44 + share * 352)) / 410 }); });
        return box.textContent;
      };
      expect(at(0), `${width} px`).toContain('x = 0.000');
      expect(at(0.5), `${width} px`).toContain('x = 5.000  →  y = 60.0000');
    }
  });

  it('a readout does not keep the last value where the curve ends', () => {
    const { box } = mount(<EquationVisualizer eq={EQUATION_ATLAS[97]} />); // no clock rests inside r = 1
    const canvas = box.find('canvas');
    canvas.rect = { left: 0, top: 0, width: 410, height: 175 };
    act(() => { canvas.dispatch('mousemove', { clientX: 200 }); });
    act(() => { canvas.dispatch('mousemove', { clientX: 50 }); });
    expect(box.textContent).toContain('x = 0.205  →  y not defined');
  });

  it('the wheel scrolls the page when a chart has nothing to zoom out of', () => {
    const { box } = mount(<ViewportCanvas charts={runHodgeCycles(DEFAULT_HODGE_PARAMS).charts} />);
    const canvas = box.find('canvas');
    canvas.rect = { left: 0, top: 0, width: 680, height: 240 };
    const wheel = (deltaY: number) => { let scrolls = false; act(() => { scrolls = canvas.dispatch('wheel', { deltaY, clientX: 340 }); }); return scrolls; };
    expect(wheel(100)).toBe(true);
    expect(wheel(-100)).toBe(false); // zooms in
    expect(box.textContent).toContain('Reset Zoom');
    expect(wheel(100)).toBe(false); // zooms out again
    expect(box.textContent).not.toContain('Reset Zoom');
    expect(wheel(100)).toBe(true);
  });
});

describe('chart axes', () => {
  /** Draws of the last frame after the background. */
  const drawn = (canvas: FakeElement) => {
    const calls = canvas.getContext().calls;
    return calls.slice(calls.map((c) => c.name).lastIndexOf('clearRect') + 2);
  };

  it('bars stand on zero and are not cut at the border', () => {
    const { charts } = runHodgeCycles(DEFAULT_HODGE_PARAMS); // K3: 1, 0, 22, 0, 1
    const { box } = mount(<ViewportCanvas charts={charts} />);
    const bars = drawn(box.find('canvas')).filter((c) => c.name === 'fillRect').map((c) => c.args as number[]);
    const heights = bars.map((b) => b[3]);
    expect(heights).toHaveLength(5);
    expect(heights[0] / heights[2]).toBeCloseTo(1 / 22, 5);
    expect(heights[1]).toBeLessThanOrEqual(1);
    expect(bars[0][0]).toBeGreaterThanOrEqual(58); // left border of the plot
    expect(bars[4][0] + bars[4][2]).toBeLessThanOrEqual(660); // right border
  });

  it('a conserved energy is drawn flat, with labels that differ', () => {
    const { charts } = runVortexBlowup({ ...DEFAULT_VORTEX_PARAMS, viscosity: 0, tEnd: 1 });
    const energy = { ...charts[0], yRightLabel: undefined, series: [charts[0].series[0]] };
    const { box } = mount(<ViewportCanvas charts={[energy]} />);
    const line = drawn(box.find('canvas')).filter((c) => c.name === 'lineTo').slice(-energy.series[0].points.length + 1).map((c) => c.args[1] as number);
    expect(Math.max(...line) - Math.min(...line)).toBeLessThan(2); // pixels; the energy changes by one part in 1e9
    const labels = canvasText(box.find('canvas')).slice(0, 5);
    expect(new Set(labels).size).toBe(5);
  });

  it('each axis says what it measures', () => {
    const { charts } = runPvsNPWitness({ ...DEFAULT_SAT_PARAMS, numVars: 14, trialsPerAlpha: 6, alphaSteps: 5 });
    const { box } = mount(<ViewportCanvas charts={[charts[0]]} />);
    expect(canvasText(box.find('canvas')).filter((t) => t.includes('↑'))).toEqual(['CDCL Conflicts ↑', '↑ P(SAT)']);
    expect(box.find('button', 'Median Conflicts').textContent).toContain('right axis');
    const curve = mount(<EquationVisualizer eq={EQUATION_ATLAS[9]} />).box;
    expect(canvasText(curve.find('canvas'))).toContain('↑ Distance d (m)');
  });

  it('the period integral is named as one of the Fermat curve, not of the surface', () => {
    const result = runHodgeCycles(DEFAULT_HODGE_PARAMS);
    expect(mount(<ViewportCanvas {...result} />).box.textContent).toContain('Fermat curve of degree 4: ∫₀¹ dx / (1 − x^4)^(3/4) ≈ 1.8540746773');
    expect(result.notes.join()).toContain('Fermat curve');
  });

  it('long numbers keep their first digits', () => {
    const { charts } = runHodgeCycles({ ...DEFAULT_HODGE_PARAMS, mode: 'complete-intersection', dim: 4, ciDegrees: '8,8,8,8,8,8' });
    const { box } = mount(<ViewportCanvas charts={charts} />);
    for (const label of canvasText(box.find('canvas')).slice(0, 5)) expect(label.length).toBeLessThanOrEqual(7); // 52 px at 6.6 px each
    const growth = mount(<EquationVisualizer eq={EQUATION_ATLAS[35]} />).box; // 100 e^(0.8 · 8) = 60184
    growth.all((e) => e.tagName === 'INPUT').forEach((slider, i) => enter(slider, [100, 0.8][i]));
    expect(growth.textContent).toContain('Rate r: 0.8');
    for (const label of canvasText(growth.find('canvas')).slice(0, 4)) expect(label.length).toBeLessThanOrEqual(6); // 39 px at 6 px each
  });
});

describe('animations', () => {
  const clears = (box: FakeElement) => box.find('canvas').getContext().calls.filter((c) => c.name === 'clearRect').length;
  const frame = () => act(() => { nextFrame(); });
  /** Everything drawn by the last frame, without the colours. */
  const picture = (box: FakeElement, first: string) => {
    const calls = box.find('canvas').getContext().calls;
    return calls.slice(calls.map((c) => c.name).lastIndexOf(first)).map((c) => ({ name: c.name, args: c.args.filter((a) => typeof a === 'number') as number[] }));
  };
  afterEach(() => { vi.unstubAllGlobals(); });

  it('the zeta picture is drawn once per frame, not as often as the processor can', async () => {
    const result = runZetaZero({ tMin: 10, tMax: 30, samples: 200, gueCount: 30 });
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false); // real time: act() would wait for the end of an endless loop
    const box = newContainer();
    const root = createRoot(box as never);
    const settle = (ms: number) => new Promise((done) => setTimeout(done, ms));
    root.render(<LabVisualizer labId="ZetaZero" result={result} />);
    await settle(150);
    expect(clears(box)).toBeLessThanOrEqual(2); // and no frame has come yet
    const before = clears(box);
    nextFrame();
    await settle(100);
    expect(clears(box)).toBe(before + 1);
    expect(box.textContent).toContain('Height t = 14.1597'); // first zero + 0.025
    root.unmount();
  });

  it('pausing keeps the particles and the turned curve where they are', () => {
    const flow = mount(<LabVisualizer labId="VortexBlowup" result={runVortexBlowup({ ...DEFAULT_VORTEX_PARAMS, tEnd: 0.3 })} />);
    for (let i = 0; i < 20; i++) frame();
    const flowing = picture(flow.box, 'drawImage');
    click(flow.box.find('button', 'Pause'));
    expect(picture(flow.box, 'drawImage')).toEqual(flowing);
    flow.unmount();

    const curve = mount(<LabVisualizer labId="HodgeCycles" result={runHodgeCycles(DEFAULT_HODGE_PARAMS)} />);
    for (let i = 0; i < 20; i++) frame();
    const turned = picture(curve.box, 'clearRect');
    click(curve.box.find('button', 'Pause'));
    frame();
    // Pausing draws the next angle at most; the start angle is 20 steps away.
    const a = turned.filter((c) => c.name === 'moveTo'), b = picture(curve.box, 'clearRect').filter((c) => c.name === 'moveTo');
    expect(Math.max(...a.map((c, i) => Math.abs(c.args[0] - b[i].args[0])))).toBeLessThan(3); // pixels
    curve.unmount();
  });

  it('a cold start of the paused lattice is shown at once', () => {
    const { box, unmount } = mount(<LabVisualizer labId="YangMillsGap" result={{} as never} />);
    for (let i = 0; i < 5; i++) frame();
    click(box.find('button', 'Pause'));
    click(box.find('button', 'Cold Start'));
    expect(box.textContent).toContain('⟨P⟩ = 1.000');
    unmount();
  });

  it('nothing moves by itself when the system asks for reduced motion, and every motion can be paused', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const still = mount(<LabVisualizer labId="HodgeCycles" result={runHodgeCycles(DEFAULT_HODGE_PARAMS)} />);
    expect(nextFrame()).toBe(0);
    still.unmount();
    vi.unstubAllGlobals();
    for (const id of [45, 62, 63, 65, 66, 76]) {
      const { box, unmount } = mount(<EquationVisualizer eq={EQUATION_ATLAS[id - 1]} />);
      expect(nextFrame(), `#${id}`).toBe(1);
      click(box.find('button', 'Pause'));
      expect(nextFrame(), `#${id} paused`).toBe(0);
      unmount();
    }
  });
});
