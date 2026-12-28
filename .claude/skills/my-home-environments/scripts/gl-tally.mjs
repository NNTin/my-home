export function glTally(scene) {
  const READ_FRAMEBUFFER = 0x8ca8;
  const DRAWS = [
    'drawElements',
    'drawArrays',
    'drawElementsInstanced',
    'drawArraysInstanced',
    'drawRangeElements',
  ];
  const tally = {
    links: 0,
    draws: 0,
    samples: new Map(),
    linked: [],
    images: { most: 0, frames: 0, outside: 0 },
  };
  window.__glTally = tally;
  const ours = (gl) => gl.canvas instanceof HTMLCanvasElement && gl.canvas.matches(scene);
  let run;
  const inRun = () => {
    if (run) return run;
    const opened = { images: 0, draws: 0 };
    run = opened;
    queueMicrotask(() => {
      run = undefined;
      if (opened.draws === 0) return void (tally.images.outside += opened.images);
      tally.images.most = Math.max(tally.images.most, opened.images);
      if (opened.images > 0) tally.images.frames++;
    });
    return opened;
  };
  const image = (source) =>
    typeof source === 'object' &&
    source !== null &&
    !ArrayBuffer.isView(source) &&
    typeof source.width === 'number';
  const stored = new WeakMap();
  const attached = new WeakMap();
  let renderbuffer = null;
  let target = null;
  const after = (object, name, run) => {
    const original = object[name];
    object[name] = function (...args) {
      const result = original.apply(this, args);
      if (ours(this)) run(args, result, this);
      return result;
    };
  };
  const attach = (samples) => {
    if (target) attached.set(target, Math.max(attached.get(target) ?? 0, samples));
  };
  const proto = WebGL2RenderingContext.prototype;
  const nameOf = (gl, program) => {
    const text = (gl.getAttachedShaders(program) ?? [])
      .map((shader) => gl.getShaderSource(shader) ?? '')
      .join('\n');
    const name = /#define SHADER_NAME (\S+)/.exec(text)?.[1] ?? 'unnamed';
    const defines = new Set(
      [
        ...text.matchAll(/#define ((?:USE|NUM)_\w+(?: \d+)?|DOUBLE_SIDED|FLAT_SHADED|ALPHATEST)/g),
      ].map(([, define]) => define),
    );
    return `${name} [${[...defines].join(' ')}]`;
  };
  after(proto, 'linkProgram', ([program], _, gl) => {
    tally.links++;
    if (tally.linked.length < 64) tally.linked.push(nameOf(gl, program));
  });
  after(proto, 'bindRenderbuffer', ([, bound]) => (renderbuffer = bound));
  const store = (samples) => renderbuffer && stored.set(renderbuffer, samples);
  after(proto, 'renderbufferStorage', () => store(0));
  after(proto, 'renderbufferStorageMultisample', ([, samples]) => store(samples));
  after(proto, 'bindFramebuffer', ([to, framebuffer]) => {
    if (to !== READ_FRAMEBUFFER) target = framebuffer;
  });
  after(proto, 'framebufferRenderbuffer', ([to, , , buffer]) => {
    if (to !== READ_FRAMEBUFFER) attach(stored.get(buffer) ?? 0);
  });
  after(proto, 'getExtension', ([name], extension) => {
    if (name !== 'WEBGL_multisampled_render_to_texture' || !extension || extension.__tallied)
      return;
    extension.__tallied = true;
    const original = extension.framebufferTexture2DMultisampleEXT;
    extension.framebufferTexture2DMultisampleEXT = function (...args) {
      attach(args[5] ?? 0);
      return original.apply(this, args);
    };
  });
  for (const name of ['texImage2D', 'texSubImage2D'])
    after(proto, name, (args) => {
      if (args[1] === 0 && image(args.at(-1))) inRun().images++;
    });
  for (const name of DRAWS)
    after(proto, name, () => {
      const samples = target ? (attached.get(target) ?? 0) : 0;
      tally.draws++;
      tally.samples.set(samples, (tally.samples.get(samples) ?? 0) + 1);
      inRun().draws++;
    });
}

export const readTally = () => ({
  links: window.__glTally.links,
  linked: [...window.__glTally.linked],
  draws: window.__glTally.draws,
  samples: Math.max(0, ...window.__glTally.samples.keys()),
  images: { ...window.__glTally.images },
});

export const clearSamples = () => window.__glTally.samples.clear();

export function drawReference() {
  const gl = document.getElementById('reference').getContext('webgl2');
  const shader = (type, source) => {
    const made = gl.createShader(type);
    gl.shaderSource(made, source);
    gl.compileShader(made);
    return made;
  };
  const program = gl.createProgram();
  gl.attachShader(
    program,
    shader(
      gl.VERTEX_SHADER,
      `#version 300 es
      void main() {
        vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
        gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
      }`,
    ),
  );
  gl.attachShader(
    program,
    shader(
      gl.FRAGMENT_SHADER,
      `#version 300 es
      precision highp float;
      out vec4 colour;
      void main() {
        vec2 at = gl_FragCoord.xy / 64.0;
        float value = 0.0;
        for (int i = 0; i < 32; i++) value += sin(at.x * float(i) + value) * cos(at.y - float(i));
        colour = vec4(fract(value), 0.5, 0.5, 1.0);
      }`,
    ),
  );
  gl.linkProgram(program);
  gl.useProgram(program);
  const pixel = new Uint8Array(4);
  const frames = [];
  for (let frame = 0; frame < 12; frame++) {
    const from = performance.now();
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    frames.push(performance.now() - from);
  }
  return frames.slice(2);
}
