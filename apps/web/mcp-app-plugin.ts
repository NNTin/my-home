import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { minifySync, type Plugin } from 'vite';
import { packageRoot, stripCore } from './sakuga-plugin';
import { VIEWER_THREE } from './src/mcp-app/elements';

export const VIEWER_ELEMENTS = ['button'] as const;
export const VIEWER_FILE = 'viewer.html';

const here = path.dirname(fileURLToPath(import.meta.url));
const TEXTURE_MODULES = ['urls', 'load'].map((name) => path.join(here, 'src/finishes', name));
const INLINED_TEXTURES = path.join(here, 'src/mcp-app/inlinedTextures.ts');

export function viewerHudSource(
  root = packageRoot(),
  names: readonly string[] = VIEWER_ELEMENTS,
): string {
  return names
    .map((name, index) => {
      const file = path.join(root, name, `${name}.js`);
      const source = readFileSync(file, 'utf8');
      return index === 0 ? source : stripCore(source, file);
    })
    .join('\n');
}

export function viewerHudScript(): string {
  const { code, errors } = minifySync('viewer-hud.js', viewerHudSource(), { module: false });
  if (errors.length > 0) {
    throw new Error(errors.map(({ message }) => message).join('\n'));
  }
  return code;
}

const inScript = (code: string) => code.replaceAll(/<\/(script)/gi, '<\\/$1');
const inStyle = (css: string) => css.replaceAll(/<\/(style)/gi, '<\\/$1');

export interface ViewerParts {
  html: string;
  scripts: ReadonlyMap<string, string>;
  styles: ReadonlyMap<string, string>;
  hud: string;
}

export function oneFile({ html, scripts, styles, hud }: ViewerParts): string {
  const used = new Set<string>();
  const named = (files: ReadonlyMap<string, string>, url: string) => {
    const name = url.replace(/^\.?\//, '');
    const content = files.get(name);
    if (content === undefined) throw new Error(`mcp-app.html names ${url}, which was not built`);
    used.add(name);
    return content;
  };
  let out = html.replace(
    /<script\b[^>]*\bsrc="([^"]+)"[^>]*><\/script>/g,
    (_tag, src: string) => `<script type="module">${inScript(named(scripts, src))}</script>`,
  );
  out = out.replace(/<link\b[^>]*\brel="modulepreload"[^>]*>\s*/g, '');
  out = out.replace(
    /<link\b[^>]*\brel="stylesheet"[^>]*\bhref="([^"]+)"[^>]*>/g,
    (_tag, href: string) => `<style>${inStyle(named(styles, href))}</style>`,
  );
  const left = [...scripts.keys(), ...styles.keys()].filter((name) => !used.has(name));
  if (left.length > 0)
    throw new Error(`The viewer is not one file: ${left.join(', ')} would be left beside it`);
  if (!out.includes('<title>')) throw new Error('mcp-app.html has no <title>');
  return out.replace('<title>', () => `<script>${inScript(hud)}</script>\n    <title>`);
}

export const FIBER_CANVAS = /@react-three\/fiber\/dist\/react-three-fiber\.esm\.js$/;
export const FIBER_REGISTERS_ALL = 'React.useMemo(() => extend(THREE), []);';

export function withoutAllOfThree(code: string): string {
  if (code.split(FIBER_REGISTERS_ALL).length !== 2)
    throw new Error(
      `@react-three/fiber's Canvas no longer registers three with "${FIBER_REGISTERS_ALL}": ` +
        'find how it does now, or the viewer carries all of three again',
    );
  return code.replace(FIBER_REGISTERS_ALL, '');
}

const ELEMENT = /(?:jsxs?|jsxDEV|createElement)\(\s*["']([a-z][A-Za-z0-9]*)["']/g;
const className = (element: string) => element.charAt(0).toUpperCase() + element.slice(1);
const fileOf = (id: string) => id.replace(/\?.*$/, '');

export function threeElements(
  code: string,
  known: (name: string) => boolean = (name) => name in THREE,
): string[] {
  const names = new Set<string>();
  for (const [, element = ''] of code.matchAll(ELEMENT)) {
    const name = className(element);
    if (known(name)) names.add(name);
  }
  return [...names].sort();
}

export const VIEWER_LIST = 'src/mcp-app/elements.ts';

export function elementFindings(
  drawn: Iterable<string>,
  registered: Iterable<string>,
  list = VIEWER_LIST,
): string[] {
  const used = new Set(drawn);
  const listed = new Set(registered);
  return [
    ...[...used]
      .filter((name) => !listed.has(name))
      .map((name) => `the viewer draws <${name}>, which ${list} does not list`),
    ...[...listed]
      .filter((name) => !used.has(name))
      .map((name) => `${list} lists ${name}, which the viewer draws nowhere`),
  ].sort();
}

export function registeredThree(
  registered: Iterable<string> = Object.keys(VIEWER_THREE),
  list = VIEWER_LIST,
): Plugin {
  const drawn = new Map<string, string[]>();
  return {
    name: 'my-home:mcp-app-three',
    enforce: 'post',
    transform(code, id) {
      const file = fileOf(id);
      drawn.set(file, threeElements(code));
      return FIBER_CANVAS.test(file) ? { code: withoutAllOfThree(code), map: null } : undefined;
    },
    generateBundle(_options, bundle) {
      const used = new Set<string>();
      let canvas = false;
      for (const file of Object.values(bundle)) {
        if (file.type !== 'chunk') continue;
        for (const [id, { renderedLength }] of Object.entries(file.modules)) {
          const module = fileOf(id);
          canvas ||= FIBER_CANVAS.test(module);
          if (renderedLength > 0) for (const name of drawn.get(module) ?? []) used.add(name);
        }
      }
      if (!canvas)
        throw new Error("The viewer was built without @react-three/fiber's Canvas: was it moved?");
      const findings = elementFindings(used, registered, list);
      if (findings.length > 0) throw new Error(findings.join('\n'));
    },
  };
}

export function inlinedTextures(): Plugin {
  return {
    name: 'my-home:mcp-app-textures',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!importer || !source.startsWith('.')) return undefined;
      const target = path.resolve(path.dirname(importer.split('?')[0]!), source);
      return TEXTURE_MODULES.includes(target.replace(/\.ts$/, '')) ? INLINED_TEXTURES : undefined;
    },
  };
}

export function viewerFile(): Plugin {
  return {
    name: 'my-home:mcp-app',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const scripts = new Map<string, string>();
      const styles = new Map<string, string>();
      let html: string | undefined;
      const others: string[] = [];
      for (const [name, file] of Object.entries(bundle)) {
        if (file.type === 'chunk') scripts.set(name, file.code);
        else if (name.endsWith('.css')) styles.set(name, String(file.source));
        else if (name.endsWith('.html')) html = String(file.source);
        else others.push(name);
        delete bundle[name];
      }
      if (html === undefined) throw new Error('The build of the viewer made no HTML');
      if (others.length > 0)
        throw new Error(`The viewer is not one file: the build also made ${others.join(', ')}`);
      this.emitFile({
        type: 'asset',
        fileName: VIEWER_FILE,
        source: oneFile({ html, scripts, styles, hud: viewerHudScript() }),
      });
    },
  };
}
