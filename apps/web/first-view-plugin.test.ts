import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  FIRST_VIEW_MODULES,
  firstViewChunks,
  withEarlyScript,
  type BundledChunk,
} from './first-view-plugin';
import { bootstrapUrl } from '@my-home/shared';

interface Page extends Window {
  __myHomeEarly?: { url: string; response: Promise<Response> };
}
const jsdom = 'jsdom';
const { JSDOM } = (await import(/* @vite-ignore */ jsdom)) as {
  JSDOM: new (html: string, options: object) => { window: Page };
};

const here = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
const INDEX = here('./index.html');
const EARLY = here('./early.js');
const FIRST = {
  chunks: ['/assets/live-layer-1.js', "/assets/it's-2.js"],
  styles: ['/assets/models-3.css'],
};

const chunk = (fileName: string, more: Partial<BundledChunk> = {}): BundledChunk => ({
  type: 'chunk',
  fileName,
  ...more,
});

function bundle(): Record<string, BundledChunk> {
  const lazy = FIRST_VIEW_MODULES.map((module, n) =>
    chunk(`assets/first-${n}.js`, {
      moduleIds: [`/repo/apps/web/${module}`],
      imports: ['assets/main.js', 'assets/shared.js'],
      viteMetadata: { importedCss: new Set(['assets/first.css', 'assets/main.css']) },
    }),
  );
  const all = [
    chunk('assets/main.js', {
      isEntry: true,
      imports: ['assets/vendor.js'],
      viteMetadata: { importedCss: new Set(['assets/main.css']) },
    }),
    chunk('assets/vendor.js'),
    chunk('assets/shared.js', { imports: ['assets/vendor.js', 'assets/deep.js'] }),
    chunk('assets/deep.js', { viteMetadata: { importedCss: new Set(['assets/deep.css']) } }),
    chunk('assets/catalog-page.js', {
      moduleIds: ['/repo/apps/web/src/catalog-page/CatalogPage.tsx'],
    }),
    { type: 'asset' as const, fileName: 'assets/style.css' },
    ...lazy,
  ];
  return Object.fromEntries(all.map((output) => [output.fileName, output]));
}

function open(url: string, answer: (url: string) => Promise<unknown>) {
  const asked: string[] = [];
  const caught: boolean[] = [];
  const { window } = new JSDOM(withEarlyScript(INDEX, EARLY, FIRST), {
    url,
    runScripts: 'dangerously',
    beforeParse(page: Omit<Page, 'fetch'> & { fetch: unknown }) {
      page.fetch = (asking: string, init: RequestInit) => {
        expect(init).toEqual({ redirect: 'manual' });
        asked.push(asking);
        const answered = answer(asking);
        const n = caught.push(false) - 1;
        const handle = answered.catch.bind(answered);
        answered.catch = (...handlers) => {
          caught[n] = true;
          return handle(...handlers);
        };
        return answered;
      };
    },
  });
  const links = (rel: string) =>
    [...window.document.querySelectorAll(`link[rel=${rel}][crossorigin]`)].map((link) =>
      link.getAttribute('href'),
    );
  const preloaded = { chunks: links('modulepreload'), styles: links('preload') };
  return { window, asked, preloaded, caught };
}

const json = (body: unknown, ok = true) => {
  const response = { ok, json: () => Promise.resolve(body), clone: () => response };
  return Promise.resolve(response);
};
const homes = (url: string) =>
  json(url === '/api/homes' ? { items: [{ id: 'a b' }] } : { id: url });

describe('the chunks of the first view', () => {
  it('are the chunks of its modules and what they import, without what the entry loads', () => {
    expect(firstViewChunks(bundle())).toEqual({
      chunks: [
        'assets/deep.js',
        ...FIRST_VIEW_MODULES.map((_, n) => `assets/first-${n}.js`),
        'assets/shared.js',
      ],
      styles: ['assets/deep.css', 'assets/first.css'],
    });
  });

  it('fail the build when a module of the first view is in no chunk', () => {
    const rest = Object.entries(bundle()).filter(([file]) => file !== 'assets/first-0.js');
    expect(() => firstViewChunks(Object.fromEntries(rest))).toThrow(FIRST_VIEW_MODULES[0]);
  });

  it('name files that exist', () => {
    for (const module of FIRST_VIEW_MODULES) expect(() => here(`./${module}`)).not.toThrow();
  });
});

describe('the script at the top of index.html', () => {
  it('comes before every other script and stylesheet', () => {
    const html = withEarlyScript(INDEX, EARLY, FIRST);
    const at = html.indexOf('<script data-chunks=');
    expect(at).toBeGreaterThan(0);
    expect(html.slice(0, at)).not.toMatch(/<script|<style|<link/);
    expect(() => withEarlyScript('<html></html>', EARLY, FIRST)).toThrow('index.html');
    expect(() => withEarlyScript(INDEX, '"</script>"', FIRST)).toThrow('early.js');
  });

  it('asks for the bootstrap of the chosen home at once, and preloads the chunks', async () => {
    const { window, asked, preloaded } = open('https://home.test/?home=a%20b&x=1', homes);
    expect(asked).toEqual(['/api/bootstrap?home=a%20b']);
    expect(preloaded).toEqual(FIRST);
    expect(window.__myHomeEarly?.url).toBe(bootstrapUrl('a b'));
    expect(await (await window.__myHomeEarly?.response)?.json()).toEqual({
      id: '/api/bootstrap?home=a%20b',
    });
  });

  it('asks for the bootstrap of the first home when the address names none', () => {
    const { window, asked } = open('https://home.test/', homes);
    expect(asked).toEqual(['/api/bootstrap']);
    expect(window.__myHomeEarly?.url).toBe(bootstrapUrl(null));
  });

  it.each([
    ['a refusal', () => json({ message: 'no' }, false)],
    ['no network', () => Promise.reject(new Error('offline'))],
  ])('handles a failure of what it asked for: %s', (_name, answer) => {
    const { asked, caught } = open('https://home.test/', answer);
    expect(asked).toEqual(['/api/bootstrap']);
    expect(caught).toEqual([true]);
  });

  it.each([
    'https://home.test/catalog',
    'https://home.test/?android=measure',
    'https://home.test/piece/x',
  ])('does nothing at %s', (url) => {
    const { window, asked, preloaded } = open(url, homes);
    expect(asked).toEqual([]);
    expect(preloaded).toEqual({ chunks: [], styles: [] });
    expect(window.__myHomeEarly).toBeUndefined();
  });
});
