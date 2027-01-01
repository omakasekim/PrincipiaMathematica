import { newContainer, type FakeElement } from './dom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { EquationVisualizer } from '../src/components/EquationVisuals';
import { ViewportCanvas } from '../src/components/ViewportCanvas';
import { EQUATION_ATLAS } from '../src/data/equationAtlas';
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
