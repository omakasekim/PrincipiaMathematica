import { FakeWorker, newContainer, type FakeElement } from './dom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../src/components/App';
import { runGoldbachSieves } from '../src/engines/goldbachSieves';
import { runHodgeCycles } from '../src/engines/hodgeCycles';
import { runPvsNPWitness } from '../src/engines/pVsNpWitness';
import { runVortexBlowup } from '../src/engines/vortexBlowup';
import { runYangMillsGap } from '../src/engines/yangMillsGap';
import { runZetaZero } from '../src/engines/zetaZero';
import type { LabResult } from '../src/engines/types';

const ENGINES: Record<string, (params: never) => LabResult> = {
  ZetaZero: runZetaZero, HodgeCycles: runHodgeCycles, GoldbachSieves: runGoldbachSieves,
  VortexBlowup: runVortexBlowup, PvsNPWitness: runPvsNPWitness, YangMillsGap: runYangMillsGap,
};

async function open(Page = App) {
  FakeWorker.all.length = 0;
  const box = newContainer();
  const root = createRoot(box as never);
  await act(async () => root.render(<Page />));
  const worker = () => FakeWorker.all[FakeWorker.all.length - 1];
  /** The worker finishes its last order. */
  const finish = (w = worker()) => {
    const order = w.sent[w.sent.length - 1];
    act(() => {
      try {
        w.onmessage!({ data: { type: 'result', runId: order.runId, result: ENGINES[order.labId](order.params as never) } });
      } catch (e) {
        w.onmessage!({ data: { type: 'error', runId: order.runId, message: (e as Error).message } });
      }
    });
  };
  const click = (e: FakeElement) => act(async () => { e.dispatch('click'); });
  const choose = (e: FakeElement, value: string | number) => act(async () => e.enter(String(value)));
  return { box, worker, finish, click, choose, close: () => act(() => root.unmount()) };
}

describe('runs', () => {
  it('a worker that fails is replaced, and the page says what happened', async () => {
    const app = await open();
    const dead = app.worker();
    act(() => dead.onerror!({ message: '' })); // what a browser reports when the worker file is missing
    const told = app.box.textContent;
    await app.click(app.box.byId('btn-run'));
    expect(app.worker(), 'the run went to the dead worker').not.toBe(dead);
    expect(told).toContain('Solver error');
    expect(told).toContain('Stopped with an error');
    expect(app.worker().sent).toHaveLength(1);
    app.finish();
    expect(app.box.textContent).not.toContain('Solver error');
    expect(app.box.textContent).toContain('Zeros Detected');
    act(() => dead.onerror!({ message: 'late' })); // a replaced worker has no say any more
    expect(app.box.textContent).not.toContain('late');
    await app.close();
  });

  it('an error stays with its lab, and late answers of a cancelled run are dropped', async () => {
    const app = await open();
    app.finish();
    await app.choose(app.box.byId('lab-dropdown'), 'HodgeCycles');
    app.finish();
    await app.choose(app.box.all((e) => e.tagName === 'SELECT')[1], 'complete-intersection');
    await app.choose(app.box.all((e) => e.getAttribute('type') === 'text')[0], '2,12');
    await app.click(app.box.byId('btn-run'));
    await app.choose(app.box.byId('lab-dropdown'), 'ZetaZero'); // has a result, so the Hodge run goes on
    app.finish();
    expect(app.box.textContent).not.toContain('Solver error');
    await app.choose(app.box.byId('lab-dropdown'), 'HodgeCycles');
    expect(app.box.textContent).toContain('Solver error: Give one to six degrees');

    await app.click(app.box.byId('btn-run'));
    const old = app.worker();
    await app.click(app.box.find('button', 'Cancel'));
    app.finish(old);
    expect(app.box.textContent).toContain('Cancelled');
    await app.close();
  });
});

describe('parameters', () => {
  it('the lattice shown is the lattice computed after a change to four dimensions', async () => {
    const app = await open();
    await app.choose(app.box.byId('lab-dropdown'), 'YangMillsGap');
    const dim = () => app.box.all((e) => e.tagName === 'SELECT')[1];
    await app.choose(dim(), 3);
    await app.choose(app.box.all((e) => e.getAttribute('type') === 'range')[0], 7);
    expect(app.box.textContent).toContain('Lattice Extent L: 7');
    await app.choose(dim(), 4);
    expect(app.box.textContent).toContain('Lattice Extent L: 5');
    await app.close();
  });
});

describe('without a mouse or without the picture', () => {
  const within = (e: FakeElement, test: (x: FakeElement) => boolean) => {
    for (let n = e.parentNode; n; n = n.parentNode) if ('tagName' in n && test(n as FakeElement)) return true;
    return false;
  };
  const nameless = (box: FakeElement) => {
    const labelled = new Set(box.all((e) => e.tagName === 'LABEL').map((e) => e.getAttribute('for')));
    return box.all((e) => ['BUTTON', 'SELECT', 'INPUT', 'CANVAS'].includes(e.tagName))
      .filter((e) => !e.getAttribute('aria-label') && !(e.tagName === 'BUTTON' && e.textContent.trim()) && !within(e, (x) => x.tagName === 'LABEL') && !labelled.has(e.getAttribute('id') ?? '-'))
      .map((e) => e.tagName);
  };

  it('every control and every picture of the labs has a name', async () => {
    const app = await open();
    for (const lab of ['ZetaZero', 'VortexBlowup', 'GoldbachSieves', 'PvsNPWitness', 'YangMillsGap', 'HodgeCycles']) {
      if (lab !== 'ZetaZero') await app.choose(app.box.byId('lab-dropdown'), lab);
      app.finish();
      expect(app.box.all((e) => e.tagName === 'CANVAS').length, lab).toBeGreaterThan(0);
      expect(nameless(app.box), lab).toEqual([]);
    }
    await app.close();
  }, 60_000);

  it('the cards of the atlas work from the keyboard', async () => {
    const app = await open();
    await app.click(app.box.byId('tab-atlas'));
    await act(async () => { await import('../src/components/EquationAtlas'); });
    expect(nameless(app.box)).toEqual([]);
    const card = app.box.all((e) => (e.getAttribute('class') ?? '').startsWith('eq-row') && e.textContent.startsWith('#21'))[0];
    expect(card.getAttribute('tabindex')).toBe('0');
    let scrolls = true;
    await act(async () => { scrolls = card.dispatch('keydown', { key: ' ' }); });
    expect(scrolls).toBe(false);
    expect(app.box.textContent).toContain('Equation #21');
    await app.close();
  });
});

describe('atlas tab', () => {
  it('the picker shows the open equation, whatever the filter', async () => {
    const app = await open();
    await app.click(app.box.byId('tab-atlas'));
    await act(async () => { await import('../src/components/EquationAtlas'); });
    const picker = app.box.byId('equation-dropdown') as FakeElement & { value: string };
    expect(picker.value).toBe('81');
    await app.choose(app.box.byId('atlas-level-dropdown'), 'Primary');
    expect(app.box.textContent).toContain('Equation #81');
    expect(picker.value).toBe('81'); // it said #1, and #1 could not be chosen
    await app.choose(picker, 1);
    expect(app.box.textContent).toContain('Equation #1');
    await app.close();
  });

  it('a jump to a lab starts one run, and none when that lab is already at work', async () => {
    const app = await open();
    app.finish();
    await app.click(app.box.byId('tab-atlas'));
    await act(async () => { await import('../src/components/EquationAtlas'); });
    const workers = FakeWorker.all.length;
    await app.choose(app.box.byId('equation-dropdown'), 84);
    await app.click(app.box.byId('btn-jump-lab'));
    expect(FakeWorker.all.slice(workers - 1).flatMap((w) => w.sent.map((m) => m.labId))).toEqual(['ZetaZero', 'GoldbachSieves']);
    await app.click(app.box.byId('tab-atlas'));
    await app.click(app.box.byId('btn-jump-lab'));
    expect(FakeWorker.all.slice(workers - 1).flatMap((w) => w.sent)).toHaveLength(2);
    await app.close();
  });

  it('a missing atlas file leaves the page alive', async () => {
    vi.doMock('../src/components/EquationAtlas', () => { throw new Error('Failed to fetch dynamically imported module'); });
    vi.resetModules();
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { App: Page } = await import('../src/components/App');
    const app = await open(Page);
    await app.click(app.box.byId('tab-atlas'));
    await act(async () => { await new Promise((done) => setTimeout(done, 50)); });
    expect(app.box.textContent).toContain('could not be loaded');
    await app.click(app.box.byId('tab-labs'));
    expect(app.box.textContent).toContain('Parameters');
    await app.close();
    quiet.mockRestore();
    vi.doUnmock('../src/components/EquationAtlas');
    vi.resetModules();
  });
});
