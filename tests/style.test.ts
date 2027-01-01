/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import source from '../src/style.css?raw';

const css = source.replace(/\/\*[\s\S]*?\*\//g, '');

interface Rule { selectors: string[]; body: string; maxWidth: number }

/** The rules in file order; a rule inside `@media (max-width: …)` keeps that width. */
function readRules(text: string, maxWidth = Infinity): Rule[] {
  const rules: Rule[] = [];
  let at = 0;
  while (at < text.length) {
    const open = text.indexOf('{', at);
    if (open < 0) break;
    let depth = 1;
    let end = open + 1;
    for (; end < text.length && depth > 0; end++) depth += text[end] === '{' ? 1 : text[end] === '}' ? -1 : 0;
    const head = text.slice(at, open).trim();
    const body = text.slice(open + 1, end - 1);
    const media = /^@media \(max-width: (\d+)px\)$/.exec(head);
    if (media) rules.push(...readRules(body, Number(media[1])));
    else rules.push({ selectors: head.split(',').map((part) => part.trim()), body, maxWidth });
    at = end;
  }
  return rules;
}

const rules = readRules(css);

/** What a single selector gets on a screen of this width: the last matching declaration wins. */
function styleOf(selector: string, width: number): Record<string, string> {
  const style: Record<string, string> = {};
  for (const rule of rules) {
    if (width > rule.maxWidth || !rule.selectors.includes(selector)) continue;
    for (const line of rule.body.split(';')) {
      const colon = line.indexOf(':');
      if (colon > 0) style[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
    }
  }
  return style;
}

describe('page layout by screen width', () => {
  it('puts the atlas and the laboratories in one column on a phone', () => {
    for (const grid of ['.atlas-layout', '.workspace-grid']) {
      expect(styleOf(grid, 390)['grid-template-columns']).toBe('minmax(0, 1fr)');
      expect(styleOf(grid, 1100)['grid-template-columns']).toBe('minmax(0, 1fr)');
    }
    expect(styleOf('.atlas-layout', 1400)['grid-template-columns']).toBe('1fr 440px');
    expect(styleOf('.workspace-grid', 1400)['grid-template-columns']).toBe('270px 1fr 310px');
  });

  it('leaves room for the chosen equation under the list on a phone', () => {
    expect(styleOf('.atlas-browser', 390)['max-height']).toBe('50vh');
    expect(styleOf('.atlas-inspector', 390)['max-height']).toBe('none');
    expect(styleOf('.atlas-inspector', 390)['border-top']).toBe('1px solid var(--border)');
  });

  it('lets the lab picker become narrower than its longest entry', () => {
    expect(styleOf('#lab-dropdown', 390)['min-width']).toBe('0');
    expect(styleOf('.lab-selector-wrap', 390)['min-width']).toBe('0');
  });

  it('never squeezes a formula or gives it an up-and-down scroll bar', () => {
    expect(styleOf('.inspector-formula', 390)['flex-shrink']).toBe('0');
    expect(styleOf('.inspector-formula', 390)['overflow-y']).toBe('hidden');
    expect(styleOf('.eq-row-tex', 1400)['overflow-y']).toBe('hidden');
  });
});
