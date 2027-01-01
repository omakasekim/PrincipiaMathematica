import { newContainer, type FakeElement } from './dom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { ViewportCanvas } from '../src/components/ViewportCanvas';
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
