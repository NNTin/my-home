// A page without a browser, for the core's effects layers: enough of the DOM for the core and a component to
// run, and a 2D context that draws nothing but remembers where each drawing went (front-layer.test.mjs).
import vm from 'node:vm';

const TAU = Math.PI * 2;

/** Points along an arc of an ellipse, as the canvas draws it. */
function arcPoints(x, y, rx, ry, turn, from, to, anticlockwise = false) {
  const turnOf = (angle) => ((angle % TAU) + TAU) % TAU;
  let sweep = anticlockwise ? -turnOf(from - to) : turnOf(to - from);
  if (Math.abs(to - from) >= TAU) sweep = anticlockwise ? -TAU : TAU;
  const points = [];
  const steps = Math.max(2, Math.ceil(Math.abs(sweep) / 0.1));
  for (let i = 0; i <= steps; i++) {
    const a = from + (sweep * i) / steps;
    const px = Math.cos(a) * rx;
    const py = Math.sin(a) * ry;
    points.push([
      x + px * Math.cos(turn) - py * Math.sin(turn),
      y + px * Math.sin(turn) + py * Math.cos(turn),
    ]);
  }
  return points;
}

/** The outline of a path as points: lines as they are, curves sampled. */
class Outline {
  constructor() {
    this.points = [];
  }
  moveTo(x, y) {
    this.points.push([x, y]);
  }
  lineTo(x, y) {
    this.points.push([x, y]);
  }
  closePath() {}
  quadraticCurveTo(cx, cy, x, y) {
    const [x0, y0] = this.points.at(-1) ?? [cx, cy];
    for (let i = 1; i <= 12; i++) {
      const t = i / 12;
      const u = 1 - t;
      this.points.push([
        u * u * x0 + 2 * u * t * cx + t * t * x,
        u * u * y0 + 2 * u * t * cy + t * t * y,
      ]);
    }
  }
  arc(x, y, r, from, to, anticlockwise) {
    this.points.push(...arcPoints(x, y, r, r, 0, from, to, anticlockwise));
  }
  ellipse(x, y, rx, ry, turn, from, to, anticlockwise) {
    this.points.push(...arcPoints(x, y, rx, ry, turn, from, to, anticlockwise));
  }
}

const ALL = [-Infinity, -Infinity, Infinity, Infinity];

/** A 2D context that draws nothing and keeps the box of what it was asked to draw, in canvas pixels. */
class Recorder extends Outline {
  constructor(canvas) {
    super();
    this.canvas = canvas;
    this.m = [1, 0, 0, 1, 0, 0];
    this.clipBox = ALL;
    this.stack = [];
    this.lineWidth = 1;
    this.lineJoin = 'miter';
    this.drawn = null;
    this.calls = 0;
  }
  at([x, y]) {
    const [a, b, c, d, e, f] = this.m;
    return [a * x + c * y + e, b * x + d * y + f];
  }
  // a path of the context holds its points as they were placed, in canvas pixels
  moveTo(x, y) {
    this.points.push(this.at([x, y]));
  }
  lineTo(x, y) {
    this.points.push(this.at([x, y]));
  }
  quadraticCurveTo(cx, cy, x, y) {
    const path = new Outline();
    path.quadraticCurveTo(cx, cy, x, y);
    this.points.push(...path.points.map((p) => this.at(p)));
  }
  arc(x, y, r, from, to, anticlockwise) {
    this.points.push(...arcPoints(x, y, r, r, 0, from, to, anticlockwise).map((p) => this.at(p)));
  }
  ellipse(x, y, rx, ry, turn, from, to, anticlockwise) {
    this.points.push(
      ...arcPoints(x, y, rx, ry, turn, from, to, anticlockwise).map((p) => this.at(p)),
    );
  }
  beginPath() {
    this.points = [];
  }
  save() {
    this.stack.push({
      m: [...this.m],
      clipBox: this.clipBox,
      lineWidth: this.lineWidth,
      lineJoin: this.lineJoin,
    });
  }
  restore() {
    Object.assign(this, this.stack.pop());
  }
  setTransform(a, b, c, d, e, f) {
    this.m = [a, b, c, d, e, f];
  }
  transform(a2, b2, c2, d2, e2, f2) {
    const [a, b, c, d, e, f] = this.m;
    this.m = [
      a * a2 + c * b2,
      b * a2 + d * b2,
      a * c2 + c * d2,
      b * c2 + d * d2,
      a * e2 + c * f2 + e,
      b * e2 + d * f2 + f,
    ];
  }
  translate(x, y) {
    this.transform(1, 0, 0, 1, x, y);
  }
  scale(x, y) {
    this.transform(x, 0, 0, y, 0, 0);
  }
  rotate(angle) {
    this.transform(Math.cos(angle), Math.sin(angle), -Math.sin(angle), Math.cos(angle), 0, 0);
  }
  pointsOf(path) {
    return path instanceof Outline ? path.points.map((p) => this.at(p)) : this.points;
  }
  mark(points, grow = 0) {
    if (!points.length) return;
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    const [cl, ct, cr, cb] = this.clipBox;
    const box = [
      Math.max(cl, Math.min(...xs) - grow),
      Math.max(ct, Math.min(...ys) - grow),
      Math.min(cr, Math.max(...xs) + grow),
      Math.min(cb, Math.max(...ys) + grow),
    ];
    if (!(box[2] > box[0] && box[3] > box[1])) return;
    this.calls++;
    const was = this.drawn;
    this.drawn = was
      ? [
          Math.min(was[0], box[0]),
          Math.min(was[1], box[1]),
          Math.max(was[2], box[2]),
          Math.max(was[3], box[3]),
        ]
      : box;
  }
  stroke(path) {
    const [a, b, c, d] = this.m;
    const scale = Math.sqrt(Math.abs(a * d - b * c));
    // a round join reaches half the line's width; a mitre's point reaches further
    const reach = this.lineJoin === 'miter' ? this.lineWidth : this.lineWidth / 2;
    this.mark(this.pointsOf(path), reach * scale);
  }
  fill(path) {
    this.mark(this.pointsOf(typeof path === 'string' ? undefined : path));
  }
  clip(path) {
    const points = this.pointsOf(typeof path === 'string' ? undefined : path);
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    const [cl, ct, cr, cb] = this.clipBox;
    this.clipBox = points.length
      ? [
          Math.max(cl, Math.min(...xs)),
          Math.max(ct, Math.min(...ys)),
          Math.min(cr, Math.max(...xs)),
          Math.min(cb, Math.max(...ys)),
        ]
      : [0, 0, 0, 0];
  }
  fillRect(x, y, w, h) {
    this.mark(
      [
        [x, y],
        [x + w, y],
        [x, y + h],
        [x + w, y + h],
      ].map((p) => this.at(p)),
    );
  }
  drawImage(_image, ...rest) {
    const [x, y, w, h] = rest.length === 8 ? rest.slice(4) : rest;
    this.fillRect(x, y, w, h);
  }
  clearRect() {}
  createPattern() {
    return {};
  }
}

function element(rect = { left: 0, top: 0, width: 0, height: 0 }, host) {
  const attributes = new Map();
  return {
    rect,
    style: { setProperty() {} },
    classList: { add() {}, remove() {}, toggle() {} },
    textContent: '',
    isConnected: true,
    setAttribute: (name, value) => attributes.set(name, String(value)),
    getAttribute: (name) => attributes.get(name) ?? null,
    hasAttribute: (name) => attributes.has(name),
    removeAttribute: (name) => attributes.delete(name),
    addEventListener() {},
    append() {},
    matches: () => false,
    focus() {},
    assignedNodes: () => [],
    toggleAttribute: (name, on) => (on ? attributes.set(name, '') : attributes.delete(name), on),
    showPopover() {},
    hidePopover() {},
    getRootNode: () => ({ host }),
    getBoundingClientRect() {
      const { left, top, width, height } = this.rect;
      return { left, top, width, height, right: left + width, bottom: top + height };
    },
  };
}

function canvasElement(rect, host) {
  const canvas = element(rect, host);
  canvas.width = 300;
  canvas.height = 150;
  canvas.getContext = () => (canvas.context ??= new Recorder(canvas));
  return canvas;
}

/** A seeded `Math.random`: the same effects on every run. */
function seeded(seed) {
  let state = seed >>> 0 || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/**
 * A page of the given size. `rects` gives the box on screen of a part of a component, by its selector.
 * @param {{ width: number, height: number, dpr: number, seed?: number, rects?: Record<string, { left: number, top: number, width: number, height: number }> }} options
 */
export function fakePage({ width, height, dpr, seed = 1, rects = {} }) {
  const page = { defined: new Map(), canvases: [], scrollX: 0, scrollY: 0, listeners: [] };
  class HTMLElement {
    constructor() {
      Object.assign(this, element(rects[':host'], this));
      const parts = new Map();
      this.shadow = {
        host: this,
        set innerHTML(_html) {},
        addEventListener() {},
        prepend() {},
        querySelector: (selector) => {
          if (!parts.has(selector)) {
            const make = selector === 'canvas' ? canvasElement : element;
            parts.set(selector, make(rects[selector], this));
          }
          return parts.get(selector);
        },
        querySelectorAll: () => [],
      };
    }
    attachShadow() {
      return this.shadow;
    }
    dispatchEvent() {}
  }
  const document = {
    readyState: 'complete',
    head: { append() {} },
    body: { append() {} },
    addEventListener() {},
    createElement(tag) {
      if (tag !== 'canvas') return element();
      // a component's back layer lies 160 px around the component
      const host = rects[':host'] ?? { left: 0, top: 0, width: 0, height: 0 };
      const canvas = canvasElement({
        left: host.left - 160,
        top: host.top - 160,
        width: host.width + 320,
        height: host.height + 320,
      });
      page.canvases.push(canvas);
      return canvas;
    },
  };
  const window = {
    document,
    HTMLElement,
    Path2D: class extends Outline {},
    CustomEvent: class {},
    Event: class {},
    innerWidth: width,
    innerHeight: height,
    devicePixelRatio: dpr,
    get scrollX() {
      return page.scrollX;
    },
    get scrollY() {
      return page.scrollY;
    },
    addEventListener: (type, fn) => page.listeners.push({ type, fn }),
    removeEventListener: (type, fn) => {
      page.listeners = page.listeners.filter((l) => l.type !== type || l.fn !== fn);
    },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    requestAnimationFrame() {},
    performance: { now: () => 0 },
    queueMicrotask,
    customElements: {
      get: (tag) => page.defined.get(tag),
      define: (tag, cls) => page.defined.set(tag, cls),
    },
  };
  window.window = window;
  const context = vm.createContext(window);
  vm.runInContext('Math.random = __random', Object.assign(context, { __random: seeded(seed) }));
  page.window = window;
  page.run = (source) => vm.runInContext(source, context);
  /** The front canvas, once the core has made it. */
  page.front = () => page.canvases.find((canvas) => canvas.className === 'sakuga-fx');
  return page;
}
