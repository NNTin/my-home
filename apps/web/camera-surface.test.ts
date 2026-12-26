// @vitest-environment node
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { SurfaceCapabilities, VisionFrameEvent } from '@my-home/shared/android';
import { describe, expect, it } from 'vitest';
import { surfaceNames } from './camera-surface-plugin';

interface Dom {
  window: Window & typeof globalThis & { eval(source: string): unknown };
}
const { JSDOM } = createRequire(import.meta.url)('jsdom') as {
  JSDOM: new (html: string, options: { runScripts: 'outside-only' }) => Dom;
};

const read = (name: string) =>
  readFileSync(new URL(`./camera-surface/${name}`, import.meta.url), 'utf8');
const page = read('index.html').replace(/<script[^>]*><\/script>/g, '');
const script = read('surface.js');
const namesScript = surfaceNames();
const fixture = VisionFrameEvent.parse(
  (
    JSON.parse(
      readFileSync(
        new URL('../../packages/shared/test-fixtures/android/vision.json', import.meta.url),
        'utf8',
      ),
    ) as { frame: unknown }
  ).frame,
);

const settle = () => new Promise((resolve) => setImmediate(resolve));

interface Sent {
  id: number;
  method: string;
  params: unknown;
}

function surface({
  names = true,
  before = (_window: Dom['window']) => {},
}: { names?: boolean; before?: (window: Dom['window']) => void } = {}) {
  const dom = new JSDOM(page, { runScripts: 'outside-only' });
  const window = dom.window;
  before(window);
  const timers: { run: () => void; ms: number; cleared: boolean }[] = [];
  Object.assign(window, {
    setTimeout: (run: () => void, ms: number) => timers.push({ run, ms, cleared: false }),
    clearTimeout: (id: number) => {
      if (timers[id - 1]) timers[id - 1]!.cleared = true;
    },
  });
  if (names) window.eval(namesScript);
  window.eval(script);
  const sent: Sent[] = [];
  const port = {
    onmessage: null as null | ((event: { data: string }) => void),
    postMessage: (text: string) => sent.push(JSON.parse(text) as Sent),
  };
  const connect = new window.Event('message');
  Object.defineProperties(connect, { ports: { value: [port] }, origin: { value: '' } });
  window.dispatchEvent(connect);
  const deliver = (message: unknown) => port.onmessage!({ data: JSON.stringify(message) });
  const answer = (method: string, result: unknown = {}) => {
    const asked = sent.filter((m) => m.method === method).at(-1)!;
    deliver({ id: asked.id, ok: true, result });
    return settle();
  };
  const refuse = (method: string, code: string) => {
    const asked = sent.filter((m) => m.method === method).at(-1)!;
    deliver({ id: asked.id, ok: false, error: { code } });
    return settle();
  };
  const event = (name: string, data: unknown) => deliver({ surface: 1, event: name, data });
  const doc = window.document;
  const toggle = doc.getElementById('objects') as HTMLElement & { checked: boolean };
  const flip = (on: boolean) => {
    toggle.checked = on;
    toggle.dispatchEvent(new window.Event('change', { bubbles: true }));
  };
  const outlines = () => [...doc.querySelectorAll('#outlines .outline')] as HTMLElement[];
  const vision = () => doc.body.getAttribute('data-app-vision');
  const methods = () => sent.map((m) => m.method);
  return { answer, refuse, event, toggle, flip, outlines, vision, methods, timers, doc, window };
}

interface PaintedToggle {
  frames: { all: string } | null;
  decode: ((url: string) => Promise<{ size: number; type: string }>) | null;
  warmed: number;
}

function withPaintedToggle(window: Dom['window']): PaintedToggle {
  const state: PaintedToggle = { frames: null, decode: null, warmed: 0 };
  class Toggle extends window.HTMLElement {
    static get frames() {
      return state.frames;
    }
    static set frames(value) {
      state.frames = value;
    }
    static get decode() {
      return state.decode;
    }
    static set decode(value) {
      state.decode = value;
    }
    static warm() {
      state.warmed += 1;
    }
  }
  window.customElements.define('sakuga-toggle', Toggle);
  Object.assign(window, {
    createImageBitmap: (blob: Blob) => Promise.resolve({ size: blob.size, type: blob.type }),
  });
  return state;
}

const painted = () => {
  const held: { toggle?: PaintedToggle } = {};
  const s = surface({ before: (window) => (held.toggle = withPaintedToggle(window)) });
  if (held.toggle === undefined) throw new Error('the surface was made without its toggle');
  return { s, toggle: held.toggle };
};

describe('the painted toggle of the camera surface', () => {
  const framesScript = (doc: Document) =>
    doc.head.querySelector<HTMLScriptElement>('script[src="frames.js"]');

  it('asks for no frames before the camera is ready, and for none where the toggle is plain', async () => {
    const { s, toggle } = painted();
    expect(s.timers).toHaveLength(0);
    expect(framesScript(s.doc)).toBeNull();
    expect(toggle.frames).toBeNull();
    const plain = surface();
    await plain.answer('camera.capabilities', { zoom: true, torch: false });
    expect(plain.timers).toHaveLength(0);
  });

  it('loads the frames once the camera is ready and the page is idle, decoded off the page', async () => {
    const { s, toggle } = painted();
    await s.answer('camera.capabilities', { zoom: true, torch: false });
    expect(framesScript(s.doc)).toBeNull();
    expect(s.timers.map((timer) => timer.ms)).toEqual([2000]);
    s.timers[0]?.run();
    expect(toggle.frames).toBeNull();
    Object.assign(s.window, { SurfaceFrames: 'data:image/webp;base64,QUJD' });
    framesScript(s.doc)?.onload?.(new s.window.Event('load'));
    expect(toggle.frames).toEqual({ all: 'data:image/webp;base64,QUJD' });
    expect(toggle.warmed).toBe(1);
    expect(await toggle.decode?.('data:image/webp;base64,QUJD')).toEqual({
      size: 3,
      type: 'image/webp',
    });
  });
});

const capable = (objects: boolean) =>
  SurfaceCapabilities.parse({ zoom: true, torch: false, stream: true, objects });

describe('the Objects toggle of the camera surface', () => {
  it('is hidden and live detection unavailable when the camera has no stream', async () => {
    const s = surface();
    await s.answer('camera.capabilities', { zoom: true, torch: false });
    expect(s.toggle.hasAttribute('hidden')).toBe(true);
    expect(s.vision()).toBe('unavailable');
    expect(s.methods()).not.toContain('vision.stream.start');
  });

  it('shows the toggle off by default and starts nothing', async () => {
    const s = surface();
    expect(s.vision()).toBe('off');
    await s.answer('camera.capabilities', capable(false));
    expect(s.toggle.hasAttribute('hidden')).toBe(false);
    expect(s.toggle.checked).toBeFalsy();
    expect(s.vision()).toBe('off');
    expect(s.methods()).not.toContain('vision.stream.start');
  });

  it('starts the stream when the app remembers the toggle on', async () => {
    const s = surface();
    await s.answer('camera.capabilities', capable(true));
    expect(s.toggle.checked).toBe(true);
    expect(s.vision()).toBe('starting');
    await s.answer('vision.stream.start');
    expect(s.vision()).toBe('running');
  });

  it('switches live detection on and off with the toggle', async () => {
    const s = surface();
    await s.answer('camera.capabilities', capable(false));
    s.flip(true);
    expect(s.methods().at(-1)).toBe('vision.stream.start');
    await s.answer('vision.stream.start');
    s.event('vision.frame', fixture);
    expect(s.outlines()).toHaveLength(1);
    s.flip(false);
    expect(s.methods().at(-1)).toBe('vision.stream.stop');
    expect(s.outlines()).toHaveLength(0);
    expect(s.vision()).toBe('off');
  });

  it('says so and stays off when the app refuses to start', async () => {
    const s = surface();
    await s.answer('camera.capabilities', capable(false));
    s.flip(true);
    await s.refuse('vision.stream.start', 'busy');
    expect(s.toggle.checked).toBe(false);
    expect(s.vision()).toBe('unavailable');
    expect(s.doc.getElementById('status')!.textContent).toBe('Objects: the phone is too warm');
  });
});

describe('the outlines of the camera surface', () => {
  const running = async () => {
    const s = surface();
    await s.answer('camera.capabilities', capable(true));
    await s.answer('vision.stream.start');
    return s;
  };

  it('draws each object at its box with its coarse class', async () => {
    const s = await running();
    s.event('vision.frame', fixture);
    const [mark] = s.outlines();
    expect(mark!.style.left).toBe('2.6%');
    expect(mark!.style.top).toBe('31.25%');
    expect(parseFloat(mark!.style.width)).toBeCloseTo(67.71, 2);
    expect(parseFloat(mark!.style.height)).toBeCloseTo(31.25, 2);
    expect(mark!.textContent).toBe('Home good');
  });

  it('clears them once the newest frame is older than half a second', async () => {
    const s = await running();
    s.event('vision.frame', fixture);
    const timer = s.timers.at(-1)!;
    expect(timer.ms).toBe(500 - fixture.ageMs);
    timer.run();
    expect(s.outlines()).toHaveLength(0);
  });

  it('drops a stale or an older frame, and draws text, never markup', async () => {
    const s = await running();
    s.event('vision.frame', { ...fixture, sequence: 5 });
    s.event('vision.frame', { ...fixture, sequence: 4, objects: [] });
    expect(s.outlines()).toHaveLength(1);
    s.event('vision.frame', { ...fixture, sequence: 6, ageMs: 500, objects: [] });
    expect(s.outlines()).toHaveLength(1);
    const object = fixture.objects[0]!;
    const markup = { ...object, labels: [{ ...object.labels[0]!, text: '<img src=x>' }] };
    s.event('vision.frame', { ...fixture, sequence: 7, objects: [markup] });
    expect(s.outlines()[0]!.querySelector('img')).toBeNull();
    expect(s.outlines()[0]!.textContent).toBe('<img src=x>');
  });

  it('pauses at the shutter, and turns off when the phone is too warm', async () => {
    const s = await running();
    s.event('vision.frame', fixture);
    s.event('vision.state', { state: 'paused', reason: null });
    expect(s.vision()).toBe('paused');
    expect(s.outlines()).toHaveLength(0);
    s.event('vision.state', { state: 'running', reason: null });
    expect(s.vision()).toBe('running');
    s.event('vision.state', { state: 'off', reason: 'thermal' });
    expect(s.vision()).toBe('off');
    expect(s.toggle.checked).toBe(false);
    expect(s.doc.getElementById('status')!.textContent).toBe(
      'Objects stopped: the phone is too warm',
    );
  });

  it('draws nothing while Objects is off', async () => {
    const s = surface();
    await s.answer('camera.capabilities', capable(false));
    s.event('vision.frame', fixture);
    expect(s.outlines()).toHaveLength(0);
  });
});

describe('the names of the outlines', () => {
  const chair = { index: 92, text: 'Chair', confidence: 0.91 };
  const person = { index: 66, text: 'Person', confidence: 0.95 };
  const frame = (names: string, object: Record<string, unknown>) => ({
    ...fixture,
    sequence: 1,
    names,
    objects: [{ ...fixture.objects[0]!, ...object }],
  });
  const running = async (capabilities: Record<string, unknown> = {}, options = {}) => {
    const s = surface(options);
    await s.answer('camera.capabilities', { ...capable(true), names: 'coarse', ...capabilities });
    await s.answer('vision.stream.start');
    return s;
  };
  const shown = (s: Awaited<ReturnType<typeof running>>) => s.outlines()[0]?.textContent ?? null;

  it('offers the Names choice, starting where the app remembers it', async () => {
    const s = await running({ names: 'words' });
    const button = s.doc.getElementById('names')!;
    expect(button.hasAttribute('hidden')).toBe(false);
    expect(button.textContent).toBe('Names: words');
    fireClick(s.doc, button);
    expect(s.methods().at(-1)).toBe('vision.names');
    await s.answer('vision.names');
    expect(button.textContent).toBe('Names: classifier');
  });

  it('has no Names choice without the tables or without an app that knows it', async () => {
    expect(
      (await running({}, { names: false })).doc.getElementById('names')!.hasAttribute('hidden'),
    ).toBe(true);
    const old = surface();
    await old.answer('camera.capabilities', capable(true));
    expect(old.doc.getElementById('names')!.hasAttribute('hidden')).toBe(true);
  });

  it('shows the crop’s word in Words, and the coarse class when it has none', async () => {
    const s = await running();
    s.event('vision.frame', frame('words', { words: [chair] }));
    expect(shown(s)).toBe('Chair');
    s.event('vision.frame', { ...frame('words', {}), sequence: 2 });
    expect(shown(s)).toBe('Home good');
  });

  it('shows a class of the classifier, and no name for one of a category that is off', async () => {
    const s = await running();
    const table = 'Kitchen & dining room table';
    const index = JSON.parse(
      namesScript.slice(namesScript.indexOf('{'), namesScript.lastIndexOf(';')),
    ).classifier.findIndex(([name]: [string]) => name === table);
    s.event(
      'vision.frame',
      frame('classifier', { labels: [{ index, text: table, confidence: 0.8 }] }),
    );
    expect(shown(s)).toBe(table);
    const someone = { index: 84, text: 'Person', confidence: 0.9 };
    s.event('vision.frame', { ...frame('classifier', { labels: [someone] }), sequence: 2 });
    expect(s.outlines()).toHaveLength(1);
    expect(shown(s)).toBe('');
  });

  it('follows the categories the page sent, and the confidence floor', async () => {
    const off = await running();
    off.event('vision.frame', frame('words', { words: [person] }));
    expect(shown(off)).toBe('Home good');
    const on = await running({ show: ['people'] });
    on.event('vision.frame', frame('words', { words: [person, chair] }));
    expect(shown(on)).toBe('Person');
    on.event('vision.frame', {
      ...frame('words', { words: [{ ...chair, confidence: 0.4 }] }),
      sequence: 2,
    });
    expect(shown(on)).toBe('Home good');
  });

  it('shows no name the model did not give at that index', async () => {
    const s = await running();
    s.event('vision.frame', frame('words', { words: [{ ...chair, index: 93 }] }));
    expect(shown(s)).toBe('Home good');
  });
});

function fireClick(doc: Document, element: Element) {
  element.dispatchEvent(
    new (doc.defaultView as Window & typeof globalThis).Event('click', { bubbles: true }),
  );
}
