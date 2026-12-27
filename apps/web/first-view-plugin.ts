import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

export const FIRST_VIEW_MODULES = [
  'src/home-viewer/home-viewer.tsx',
  'src/catalog-pieces/catalog-pieces.ts',
  'src/catalog-pieces/catalog-types.ts',
  'src/views/render-views.ts',
  'src/photos-panel/PhotosPanel.tsx',
  'src/live/live-layer.tsx',
  'src/models/model-layer.tsx',
] as const;

const ANCHOR = '<meta charset="UTF-8" />';
const NOTHING: FirstView = { chunks: [], styles: [] };

export interface BundledChunk {
  type: 'chunk' | 'asset';
  fileName: string;
  isEntry?: boolean;
  moduleIds?: readonly string[];
  imports?: readonly string[];
  viteMetadata?: { importedCss?: ReadonlySet<string> } | undefined;
}

export interface FirstView {
  chunks: string[];
  styles: string[];
}

export function firstViewChunks(
  bundle: Readonly<Record<string, BundledChunk>>,
  modules: readonly string[] = FIRST_VIEW_MODULES,
): FirstView {
  const chunks = Object.values(bundle).filter((output) => output.type === 'chunk');
  const initial = new Set<string>();
  const reach = (file: string, into: Set<string>) => {
    if (into.has(file)) return;
    into.add(file);
    for (const imported of bundle[file]?.imports ?? []) reach(imported, into);
  };
  for (const chunk of chunks) if (chunk.isEntry) reach(chunk.fileName, initial);
  const wanted = new Set<string>();
  for (const module of modules) {
    const home = chunks.find((chunk) => chunk.moduleIds?.some((id) => id.endsWith(`/${module}`)));
    if (!home) throw new Error(`the first view's module ${module} is in no chunk`);
    reach(home.fileName, wanted);
  }
  const css = (files: ReadonlySet<string>) =>
    new Set([...files].flatMap((file) => [...(bundle[file]?.viteMetadata?.importedCss ?? [])]));
  const loaded = css(initial);
  return {
    chunks: [...wanted].filter((file) => !initial.has(file)).sort(),
    styles: [...css(wanted)].filter((file) => !loaded.has(file)).sort(),
  };
}

const attribute = (value: string) => value.replaceAll('&', '&amp;').replaceAll("'", '&#39;');

export function withEarlyScript(html: string, source: string, first: FirstView): string {
  if (!html.includes(ANCHOR)) throw new Error(`index.html has no ${ANCHOR}`);
  if (source.includes('</script')) throw new Error('early.js would end its own script tag');
  const list = (files: readonly string[]) => attribute(JSON.stringify(files));
  const lists = `data-chunks='${list(first.chunks)}' data-styles='${list(first.styles)}'`;
  return html.replace(ANCHOR, `${ANCHOR}\n    <script ${lists}>${source.trim()}</script>`);
}

export function firstView(): Plugin {
  const source = () => readFileSync(new URL('./early.js', import.meta.url), 'utf8');
  let base = '/';
  return {
    name: 'my-home:first-view',
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, context) {
        const first = context.bundle ? firstViewChunks(context.bundle) : NOTHING;
        const served = (files: string[]) => files.map((file) => `${base}${file}`);
        return withEarlyScript(html, source(), {
          chunks: served(first.chunks),
          styles: served(first.styles),
        });
      },
    },
  };
}
