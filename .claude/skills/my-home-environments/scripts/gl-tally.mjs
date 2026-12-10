export function glTally(scene) {
  const READ_FRAMEBUFFER = 0x8ca8;
  const DRAWS = [
    'drawElements',
    'drawArrays',
    'drawElementsInstanced',
    'drawArraysInstanced',
    'drawRangeElements',
  ];
  const tally = { links: 0, draws: 0, samples: new Map() };
  window.__glTally = tally;
  const ours = (gl) => gl.canvas instanceof HTMLCanvasElement && gl.canvas.matches(scene);
  const stored = new WeakMap();
  const attached = new WeakMap();
  let renderbuffer = null;
  let target = null;
  const after = (object, name, run) => {
    const original = object[name];
    object[name] = function (...args) {
      const result = original.apply(this, args);
      if (ours(this)) run(args, result);
      return result;
    };
  };
  const attach = (samples) => {
    if (target) attached.set(target, Math.max(attached.get(target) ?? 0, samples));
  };
  const proto = WebGL2RenderingContext.prototype;
  after(proto, 'linkProgram', () => tally.links++);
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
  for (const name of DRAWS)
    after(proto, name, () => {
      const samples = target ? (attached.get(target) ?? 0) : 0;
      tally.draws++;
      tally.samples.set(samples, (tally.samples.get(samples) ?? 0) + 1);
    });
}

export const readTally = () => ({
  links: window.__glTally.links,
  draws: window.__glTally.draws,
  samples: Math.max(0, ...window.__glTally.samples.keys()),
});

export const clearSamples = () => window.__glTally.samples.clear();
