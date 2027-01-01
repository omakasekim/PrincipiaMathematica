import { canvasText, newContainer, type FakeElement } from './dom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { EquationVisualizer } from '../src/components/EquationVisuals';
import { ViewportCanvas } from '../src/components/ViewportCanvas';
import { EQUATION_ATLAS } from '../src/data/equationAtlas';
import { DEFAULT_VORTEX_PARAMS, runVortexBlowup } from '../src/engines/vortexBlowup';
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
