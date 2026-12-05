import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { minifySync, type Plugin } from 'vite';
import { packageRoot, stripCore } from './sakuga-plugin';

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
