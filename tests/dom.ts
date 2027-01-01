/**
 * A small document for component tests: enough of the DOM for React to mount, update and receive
 * events. Canvases record what is drawn. Frames and workers run only when a test asks for it.
 * Import this file before anything that imports React.
 */
type Listener = (event: FakeEvent) => void;

export interface FakeEvent {
  type: string;
  target: FakeNode;
  currentTarget: FakeNode | null;
  defaultPrevented: boolean;
  cancelBubble: boolean;
  preventDefault(): void;
  stopPropagation(): void;
  [key: string]: unknown;
}

export class FakeNode {
  parentNode: FakeNode | null = null;
  childNodes: FakeNode[] = [];
  ownerDocument: FakeDocument;
  private listeners: { type: string; fn: Listener; capture: boolean; passive: boolean }[] = [];

  constructor(readonly nodeType: number, readonly nodeName: string, doc: FakeDocument | null) {
    this.ownerDocument = doc ?? (this as unknown as FakeDocument);
  }

  get firstChild(): FakeNode | null { return this.childNodes[0] ?? null; }
  get lastChild(): FakeNode | null { return this.childNodes[this.childNodes.length - 1] ?? null; }
  get nextSibling(): FakeNode | null {
    const all = this.parentNode?.childNodes ?? [];
    return all[all.indexOf(this) + 1] ?? null;
  }
  get textContent(): string { return this.childNodes.map((c) => c.textContent).join(''); }
  set textContent(text: string) {
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = [];
    if (text !== '') this.appendChild(this.ownerDocument.createTextNode(text));
  }

  appendChild(node: FakeNode): FakeNode { return this.insertBefore(node, null); }
  insertBefore(node: FakeNode, before: FakeNode | null): FakeNode {
    node.parentNode?.removeChild(node);
    this.childNodes.splice(before ? this.childNodes.indexOf(before) : this.childNodes.length, 0, node);
    node.parentNode = this;
    return node;
  }
  removeChild(node: FakeNode): FakeNode {
    const i = this.childNodes.indexOf(node);
    if (i < 0) throw new Error('removeChild: not a child of this node');
    this.childNodes.splice(i, 1);
    node.parentNode = null;
    return node;
  }
  contains(node: FakeNode | null): boolean {
    for (let n = node; n; n = n.parentNode) if (n === this) return true;
    return false;
  }

  addEventListener(type: string, fn: Listener, options?: boolean | { capture?: boolean; passive?: boolean }): void {
    const o = typeof options === 'object' ? options : { capture: options };
    this.listeners.push({ type, fn, capture: o.capture ?? false, passive: o.passive ?? false });
  }
  removeEventListener(type: string, fn: Listener, options?: boolean | { capture?: boolean }): void {
    const capture = (typeof options === 'object' ? options.capture : options) ?? false;
    this.listeners = this.listeners.filter((l) => l.type !== type || l.fn !== fn || l.capture !== capture);
  }
  /** Runs the capture and the bubble phase; false when the default action was prevented. */
  dispatch(type: string, init: Record<string, unknown> = {}): boolean {
    let passive = false;
    const event: FakeEvent = {
      bubbles: true, cancelable: true, timeStamp: Date.now(), ...init, type, target: this, currentTarget: null, defaultPrevented: false, cancelBubble: false,
      preventDefault() { if (!passive) this.defaultPrevented = true; },
      stopPropagation() { this.cancelBubble = true; },
    };
    const path: FakeNode[] = [];
    for (let n: FakeNode | null = this; n; n = n.parentNode) path.push(n);
    for (const capture of [true, false]) {
      for (const node of capture ? [...path].reverse() : path) {
        for (const l of node.listeners.filter((x) => x.type === type && x.capture === capture)) {
          if (event.cancelBubble) break;
          event.currentTarget = node;
          passive = l.passive;
          l.fn(event);
        }
      }
    }
    return !event.defaultPrevented;
  }
}

class FakeText extends FakeNode {
  nodeValue: string;
  constructor(text: string, doc: FakeDocument) { super(3, '#text', doc); this.nodeValue = text; }
  get textContent(): string { return this.nodeValue; }
  set textContent(text: string) { this.nodeValue = text; }
}

/** Records every call; properties are kept as plain values. */
export interface FakeContext { calls: { name: string; args: unknown[] }[]; [key: string]: unknown }

function fakeContext(): FakeContext {
  const calls: FakeContext['calls'] = [];
  const values: Record<string, unknown> = { calls };
  return new Proxy(values, {
    get: (t, key: string) => key in t ? t[key] : (...args: unknown[]) => {
      calls.push({ name: key, args });
      if (key === 'createImageData') return { data: new Uint8ClampedArray((args[0] as number) * (args[1] as number) * 4) };
      return undefined;
    },
    set: (t, key: string, v) => { t[key] = v; return true; },
  }) as FakeContext;
}

export class FakeElement extends FakeNode {
  readonly tagName: string;
  readonly namespaceURI = 'http://www.w3.org/1999/xhtml';
  readonly style: Record<string, unknown> = { setProperty(name: string, v: string) { this[name] = v; } };
  readonly attributes = new Map<string, string>();
  /** Size and place on the page, set by the tests. */
  rect = { left: 0, top: 0, width: 0, height: 0 };
  selected = false;
  defaultSelected = false;
  clicks = 0;
  private html = '';
  private ctx: FakeContext | null = null;

  constructor(tag: string, doc: FakeDocument) { super(1, tag.toUpperCase(), doc); this.tagName = tag.toUpperCase(); }

  setAttribute(name: string, v: unknown): void { this.attributes.set(name.toLowerCase(), String(v)); }
  getAttribute(name: string): string | null { return this.attributes.get(name.toLowerCase()) ?? null; }
  removeAttribute(name: string): void { this.attributes.delete(name.toLowerCase()); }
  hasAttribute(name: string): boolean { return this.attributes.has(name.toLowerCase()); }

  get innerHTML(): string { return this.html; }
  set innerHTML(html: string) { this.html = html; }
  get options(): FakeElement[] { return this.all((e) => e.tagName === 'OPTION'); }
  get width(): number { return Number(this.getAttribute('width') ?? 0); }
  set width(v: number) { this.setAttribute('width', v); }
  get height(): number { return Number(this.getAttribute('height') ?? 0); }
  set height(v: number) { this.setAttribute('height', v); }
  getBoundingClientRect() { return this.rect; }
  getContext(): FakeContext { return (this.ctx ??= fakeContext()); }
  focus(): void { this.ownerDocument.activeElement = this; }
  click(): void { this.clicks++; }
  enter(_value: string): void { throw new Error(`<${this.tagName}> takes no input`); }

  all(test: (e: FakeElement) => boolean): FakeElement[] {
    const out: FakeElement[] = [];
    const walk = (n: FakeNode) => n.childNodes.forEach((c) => { if (c instanceof FakeElement) { if (test(c)) out.push(c); walk(c); } });
    walk(this);
    return out;
  }
  /** The only element with this tag whose text contains `text`. */
  find(tag: string, text = ''): FakeElement {
    const hits = this.all((e) => e.tagName === tag.toUpperCase() && e.textContent.includes(text));
    if (hits.length !== 1) throw new Error(`${hits.length} elements <${tag}> with "${text}"`);
    return hits[0];
  }
  byId(id: string): FakeElement {
    const hit = this.all((e) => e.getAttribute('id') === id)[0];
    if (!hit) throw new Error(`no element #${id}`);
    return hit;
  }
}

/** React follows the value of form fields through the accessor on their class. */
class FakeField extends FakeElement {
  private current = '';
  checked = false;
  get type(): string { return this.getAttribute('type') ?? (this.tagName === 'SELECT' ? 'select-one' : 'text'); }
  get value(): string {
    if (this.tagName === 'SELECT') return this.options.find((o) => o.selected)?.getAttribute('value') ?? '';
    return this.current;
  }
  set value(v: string) {
    if (this.tagName === 'SELECT') for (const o of this.options) o.selected = o.getAttribute('value') === v;
    else this.current = v;
  }
  /** As a user does it: past the setter that React puts on the element itself. */
  enter(value: string): void {
    Object.getOwnPropertyDescriptor(FakeField.prototype, 'value')!.set!.call(this, value);
    this.dispatch('input');
    this.dispatch('change');
  }
}

class FakeOption extends FakeElement {
  get value(): string { return this.getAttribute('value') ?? this.textContent; }
  set value(v: string) { this.setAttribute('value', v); }
}

class FakeDocument extends FakeNode {
  readonly documentElement: FakeElement;
  readonly body: FakeElement;
  activeElement: FakeElement;
  defaultView: unknown = null;
  /** React looks for this name to see that input events exist. */
  oninput = null;
  constructor() {
    super(9, '#document', null);
    this.documentElement = new FakeElement('html', this);
    this.body = new FakeElement('body', this);
    this.activeElement = this.body;
    this.appendChild(this.documentElement);
    this.documentElement.appendChild(this.body);
  }
  createElement(tag: string): FakeElement {
    if (/^(input|select|textarea)$/i.test(tag)) return new FakeField(tag, this);
    return /^option$/i.test(tag) ? new FakeOption(tag, this) : new FakeElement(tag, this);
  }
  createElementNS(_: string, tag: string): FakeElement { return this.createElement(tag); }
  createTextNode(text: string): FakeNode { return new FakeText(text, this); }
}

export class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { message: string }) => void) | null = null;
  terminated = false;
  sent: { runId: number; labId: string; params: Record<string, unknown> }[] = [];
  constructor() { FakeWorker.all.push(this); }
  postMessage(message: FakeWorker['sent'][number]): void { this.sent.push(message); }
  terminate(): void { this.terminated = true; }
}

const doc = new FakeDocument();
const frames = new Map<number, (time: number) => void>();
let frameId = 0;

const globals: Record<string, unknown> = {
  window: globalThis, document: doc, HTMLIFrameElement: class {}, Worker: FakeWorker, IS_REACT_ACT_ENVIRONMENT: true,
  location: { search: '', origin: 'https://example.test', pathname: '/' },
  requestAnimationFrame: (fn: (time: number) => void) => { frames.set(++frameId, fn); return frameId; },
  cancelAnimationFrame: (id: number) => { frames.delete(id); },
};
for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
doc.defaultView = globalThis;

/** Runs the callbacks waiting for the next frame and returns how many there were. */
export function nextFrame(): number {
  const waiting = [...frames.values()];
  frames.clear();
  for (const fn of waiting) fn(0);
  return waiting.length;
}

export function newContainer(): FakeElement {
  const div = doc.createElement('div');
  doc.body.appendChild(div);
  return div;
}

/** What a canvas shows as text since its last clearing. */
export function canvasText(canvas: FakeElement): string[] {
  const calls = canvas.getContext().calls;
  const start = calls.map((c) => c.name).lastIndexOf('clearRect');
  return calls.slice(start + 1).filter((c) => c.name === 'fillText').map((c) => String(c.args[0]));
}
