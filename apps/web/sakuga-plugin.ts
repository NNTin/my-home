import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { Plugin } from 'vite';

export const HUD_ELEMENTS = [
  'button',
  'toggle',
  'slider',
  'checkbox',
  'input',
  'tabs',
  'toast',
  'icon-button',
  'badge',
  'segmented',
  'field',
  'panel',
  'fold',
  'card',
  'sheet',
  'compass',
  'map',
  'pad',
  'shutter',
  'stepper',
  'scene-clock',
  'tooltip',
] as const;

export const LAZY_ELEMENTS = ['colour-wheel'] as const;
export const ELEMENT_MODULE = 'virtual:sakuga-element/';

const CORE_START = '// >>> sakuga core';
const CORE_END = '// <<< sakuga core';
export const COMPONENT_END = 'component(window.SakugaFX);\n})();';

export function stripCore(source: string, file: string): string {
  const start = source.indexOf(CORE_START);
  const end = source.indexOf(CORE_END);
  if (start < 0 || end < start) throw new Error(`${file}: no sakuga core markers`);
  const lineStart = source.lastIndexOf('\n', start) + 1;
  const lineEnd = source.indexOf('\n', end);
  const stripped = source.slice(0, lineStart) + source.slice(lineEnd + 1);
  if (stripped.includes('sakuga core') || !stripped.trimEnd().endsWith(COMPONENT_END))
    throw new Error(`${file}: does not end in ${COMPONENT_END} once its core is gone`);
  return stripped;
}

const FRAMES_START = '// >>> frames';
const FRAMES_END = '// <<< frames';
export function stripFrames(source: string, file: string): string {
  const start = source.indexOf(FRAMES_START);
  const end = source.indexOf(FRAMES_END);
  if (start < 0 || end < start) throw new Error(`${file}: no frames markers`);
  const lineEnd = source.indexOf('\n', start);
  return source.slice(0, lineEnd + 1) + "const SHEET = '';\n" + source.slice(end);
}

export function packageRoot(): string {
  return path.dirname(createRequire(import.meta.url).resolve('@my-home/sakuga-vfx/package.json'));
}

export function hudSource(root = packageRoot(), names: readonly string[] = HUD_ELEMENTS): string {
  const parts = names.map((name) => {
    const file = path.join(root, name, `${name}.js`);
    const source = stripCore(readFileSync(file, 'utf8'), file);
    return name === 'toggle' ? stripFrames(source, file) : source;
  });
  parts.push(readFileSync(path.join(root, 'icons/icons.js'), 'utf8'));
  return (
    '// Sakuga VFX for my-home: the HUD elements without their core (the loading bar has set window.SakugaFX), and the icons.\n' +
    parts.join('\n')
  );
}

export function elementSource(name: string, root = packageRoot()): string {
  const file = path.join(root, name, `${name}.js`);
  return stripCore(readFileSync(file, 'utf8'), file);
}

export function withSakugaScripts(html: string, progress: string, hud: string): string {
  if (!html.includes('<title>')) throw new Error('index.html has no <title>');
  return html.replace(
    '<title>',
    `<script src="${progress}"></script>\n    <script defer src="${hud}"></script>\n    <title>`,
  );
}

const DEV = { progress: '/@my-home/sakuga-progress.js', hud: '/@my-home/sakuga-hud.js' };
export const TOGGLE = { rest: 'toggle/rest.webp', all: 'toggle/frames.webp' } as const;
const DEV_TOGGLE = {
  rest: '/@my-home/sakuga-toggle-rest.webp',
  all: '/@my-home/sakuga-toggle-frames.webp',
};
export const TOGGLE_FRAMES = 'virtual:sakuga-toggle-frames';
const devElement = (name: string) => `/@my-home/sakuga-${name}.js`;
const lazyElement = (id: string) => {
  const name = id.startsWith(`\0${ELEMENT_MODULE}`) ? id.slice(ELEMENT_MODULE.length + 1) : '';
  return (LAZY_ELEMENTS as readonly string[]).includes(name) ? name : undefined;
};
const hash = (text: string | Buffer) => createHash('sha256').update(text).digest('hex').slice(0, 8);

export function sakuga(): Plugin {
  const root = packageRoot();
  const progressFile = path.join(root, 'progress/progress.js');
  let base = '/';
  let build = false;
  const names = { progress: '', hud: '' };
  return {
    name: 'my-home:sakuga',
    configResolved(config) {
      base = config.base;
      build = config.command === 'build';
    },
    configureServer(server) {
      const serve = (url: string, body: () => string | Buffer, type = 'text/javascript') =>
        server.middlewares.use(url, (_req, res) => {
          res.setHeader('Content-Type', type);
          res.end(body());
        });
      serve(DEV.progress, () => readFileSync(progressFile));
      serve(DEV.hud, () => hudSource(root));
      for (const name of LAZY_ELEMENTS) serve(devElement(name), () => elementSource(name, root));
      serve(DEV_TOGGLE.rest, () => readFileSync(path.join(root, TOGGLE.rest)), 'image/webp');
      serve(DEV_TOGGLE.all, () => readFileSync(path.join(root, TOGGLE.all)), 'image/webp');
    },
    resolveId(id) {
      if (id === TOGGLE_FRAMES || id.startsWith(ELEMENT_MODULE)) return `\0${id}`;
      return undefined;
    },
    load(id) {
      const element = lazyElement(id);
      if (element) {
        if (!build) return `export const url = ${JSON.stringify(devElement(element))};`;
        const source = elementSource(element, root);
        const fileName = `assets/sakuga-${element}-${hash(source)}.js`;
        this.emitFile({ type: 'asset', fileName, source });
        return `export const url = ${JSON.stringify(`${base}${fileName}`)};`;
      }
      if (id !== `\0${TOGGLE_FRAMES}`) return undefined;
      if (!build)
        return `export const rest = ${JSON.stringify(DEV_TOGGLE.rest)}, all = ${JSON.stringify(DEV_TOGGLE.all)};`;
      const url = (key: keyof typeof TOGGLE, prefix: string) => {
        const source = readFileSync(path.join(root, TOGGLE[key]));
        const fileName = `assets/${prefix}-${hash(source)}.webp`;
        this.emitFile({ type: 'asset', fileName, source });
        return `${base}${fileName}`;
      };
      return `export const rest = ${JSON.stringify(url('rest', 'sakuga-toggle-rest'))}, all = ${JSON.stringify(url('all', 'sakuga-toggle-frames'))};`;
    },
    buildStart() {
      if (!build) return;
      names.progress = `assets/sakuga-progress-${hash(readFileSync(progressFile))}.js`;
      names.hud = `assets/sakuga-hud-${hash(hudSource(root))}.js`;
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: names.progress,
        source: readFileSync(progressFile),
      });
      this.emitFile({ type: 'asset', fileName: names.hud, source: hudSource(root) });
    },
    transformIndexHtml: {
      order: 'post',
      handler: (html) =>
        build
          ? withSakugaScripts(html, `${base}${names.progress}`, `${base}${names.hud}`)
          : withSakugaScripts(html, DEV.progress, DEV.hud),
    },
  };
}
