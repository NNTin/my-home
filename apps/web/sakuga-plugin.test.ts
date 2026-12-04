import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  COMPONENT_END,
  elementSource,
  ELEMENT_MODULE,
  HUD_ELEMENTS,
  hudSource,
  LAZY_ELEMENTS,
  packageRoot,
  stripCore,
  sakuga,
  stripFrames,
  withSakugaScripts,
} from './sakuga-plugin';

const root = packageRoot();
const element = (name: string) => readFileSync(path.join(root, name, `${name}.js`), 'utf8');
interface Page extends Window {
  eval(code: string): unknown;
  close(): void;
}
const jsdom = 'jsdom';
const { JSDOM } = (await import(/* @vite-ignore */ jsdom)) as {
  JSDOM: new (html: string, options: object) => { window: Page };
};

const CORE_LINE = 'if (window.SakugaFX) return;';

describe('sakuga-hud', () => {
  it('holds every HUD element, each without the core and ending in component(window.SakugaFX)', () => {
    const hud = hudSource();
    for (const name of HUD_ELEMENTS) {
      expect(element(name)).toContain(CORE_LINE);
      const stripped = stripCore(element(name), name);
      expect(stripped).not.toContain(CORE_LINE);
      expect(stripped).not.toContain('sakuga core');
      expect(stripped.trimEnd().endsWith(COMPONENT_END)).toBe(true);
      expect(hud).toContain(name === 'toggle' ? stripFrames(stripped, name) : stripped);
      expect(hud).toContain(`fx.define('sakuga-${name}'`);
    }
    expect(hud).not.toContain(CORE_LINE);
    expect(hud).not.toContain('class Spring');
    expect(hud).toContain('fx.icon = ');
    const whole = HUD_ELEMENTS.reduce((sum, name) => sum + element(name).length, 0);
    expect(hud.length).toBeLessThan(whole / 3);
  });

  it('holds the painted toggle without its inline frames: they are two lazy files (§9.3, §9.4)', () => {
    const hud = hudSource();
    expect(element('toggle')).toContain('data:image/webp;base64,');
    expect(hud).not.toContain('data:image/webp;base64,');
    expect(hud).toContain("const SHEET = '';");
    expect(() => stripFrames('const SHEET = 1;', 'x.js')).toThrow(/no frames markers/);
  });

  it('refuses a file without the core markers', () => {
    expect(() => stripCore('(() => { component(window.SakugaFX); })();', 'x.js')).toThrow(
      /no sakuga core markers/,
    );
  });

  it('runs on the progress bar’s core: every element is defined, the icons are there, no canvas takes a pointer', () => {
    const { window: page } = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
      runScripts: 'outside-only',
      pretendToBeVisual: true,
    });
    page.matchMedia = (query: string) =>
      ({ matches: false, media: query, addEventListener() {} }) as unknown as MediaQueryList;
    page.eval(readFileSync(path.join(root, 'progress/progress.js'), 'utf8'));
    page.eval(hudSource());
    const fx = (page as unknown as { SakugaFX: { Base: unknown; icon(name: string): string } })
      .SakugaFX;
    for (const name of HUD_ELEMENTS) {
      const defined = page.customElements.get(`sakuga-${name}`);
      expect(defined, name).toBeDefined();
      expect(Object.getPrototypeOf(defined), name).toBe(fx.Base);
    }
    expect(fx.icon('walk')).toMatch(/^<svg class="sk-icon"/);
    expect(fx.icon('nothing')).toBe('');

    const pageStyle = page.document.head.textContent ?? '';
    expect(pageStyle).toMatch(/canvas\.sakuga-fx\{[^}]*pointer-events:none/);
    const button = page.document.createElement('sakuga-button');
    button.setAttribute('variant', 'secondary');
    page.document.body.append(button);
    expect(button.shadowRoot?.querySelector('style')?.textContent).toMatch(
      /canvas\.back\{[^}]*pointer-events:none/,
    );
    page.close();
  });
});

describe('the lazy elements', () => {
  it('stay out of sakuga-hud and run on the core the page already has', () => {
    const hud = hudSource();
    const { window: page } = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
      runScripts: 'outside-only',
      pretendToBeVisual: true,
    });
    page.matchMedia = (query: string) =>
      ({ matches: false, media: query, addEventListener() {} }) as unknown as MediaQueryList;
    page.eval(readFileSync(path.join(root, 'progress/progress.js'), 'utf8'));
    for (const name of LAZY_ELEMENTS) {
      expect(HUD_ELEMENTS as readonly string[]).not.toContain(name);
      expect(hud).not.toContain(`fx.define('sakuga-${name}'`);
      const source = elementSource(name);
      expect(source).not.toContain(CORE_LINE);
      expect(source.trimEnd().endsWith(COMPONENT_END)).toBe(true);
      page.eval(source);
      expect(page.customElements.get(`sakuga-${name}`), name).toBeDefined();
    }
    page.close();
  });

  it('answer their virtual module with the address of their script', () => {
    const plugin = sakuga() as unknown as {
      configResolved(config: { base: string; command: string }): void;
      resolveId(id: string): string | undefined;
      load(this: unknown, id: string): string | undefined;
    };
    plugin.configResolved({ base: '/', command: 'serve' });
    const id = plugin.resolveId(`${ELEMENT_MODULE}colour-wheel`)!;
    expect(plugin.load.call({}, id)).toBe('export const url = "/@my-home/sakuga-colour-wheel.js";');
    expect(plugin.load.call({}, plugin.resolveId(`${ELEMENT_MODULE}nothing`)!)).toBeUndefined();
    const emitted: { fileName: string; source: string }[] = [];
    plugin.configResolved({ base: '/', command: 'build' });
    const built = plugin.load.call({ emitFile: (file: never) => emitted.push(file) }, id);
    expect(emitted).toHaveLength(1);
    expect(emitted[0]!.fileName).toMatch(/^assets\/sakuga-colour-wheel-[0-9a-f]{8}\.js$/);
    expect(emitted[0]!.source).toBe(elementSource('colour-wheel'));
    expect(built).toBe(`export const url = "/${emitted[0]!.fileName}";`);
  });
});

describe('index.html', () => {
  it('loads the progress bar, then sakuga-hud (deferred), then the module entry', () => {
    const html = withSakugaScripts(
      readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8'),
      '/assets/sakuga-progress-1.js',
      '/assets/sakuga-hud-2.js',
    );
    const progress = html.indexOf('<script src="/assets/sakuga-progress-1.js"></script>');
    const hud = html.indexOf('<script defer src="/assets/sakuga-hud-2.js"></script>');
    const title = html.indexOf('<title>');
    const entry = html.indexOf('<script type="module"');
    expect(progress).toBeGreaterThan(html.indexOf('name="viewport"'));
    expect(hud).toBeGreaterThan(progress);
    expect(title).toBeGreaterThan(hud);
    expect(entry).toBeGreaterThan(title);
  });
});
