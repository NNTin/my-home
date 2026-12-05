import { runInNewContext } from 'node:vm';
import { gzipSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { oneFile, VIEWER_ELEMENTS, viewerHudScript, viewerHudSource } from './mcp-app-plugin';
import { COMPONENT_END } from './sakuga-plugin';

const html =
  '<!doctype html><html><head><meta charset="UTF-8" /><title>v</title>' +
  '<script type="module" crossorigin src="/assets/mcp-app-a.js"></script>' +
  '<link rel="modulepreload" crossorigin href="/assets/vendor-b.js">' +
  '<link rel="stylesheet" crossorigin href="/assets/mcp-app-a.css"></head>' +
  '<body><div id="root"></div></body></html>';

describe("the one file of the MCP App's viewer", () => {
  const scripts = new Map([['assets/mcp-app-a.js', 'const a = "</script><b>$&$1";']]);
  const styles = new Map([['assets/mcp-app-a.css', 'a::after{content:"</style>"}']]);

  it('holds the script, the styles and the HUD elements inline, and names no file', () => {
    const file = oneFile({ html, scripts, styles, hud: 'window.SakugaFX = "$&";' });
    expect(file).toContain('<script type="module">const a = "<\\/script><b>$&$1";</script>');
    expect(file).toContain('<style>a::after{content:"<\\/style>"}</style>');
    expect(file).toContain('<script>window.SakugaFX = "$&";</script>\n    <title>v</title>');
    expect(file).not.toMatch(/\bsrc=|\bhref=|modulepreload/);
    expect(file.indexOf('window.SakugaFX')).toBeLessThan(file.indexOf('const a ='));
  });

  it('fails when the build made a file the HTML does not name, or names one that was not built', () => {
    const extra = new Map([...scripts, ['assets/lazy-c.js', 'export{}']]);
    expect(() => oneFile({ html, scripts: extra, styles, hud: '' })).toThrow(
      'The viewer is not one file: assets/lazy-c.js',
    );
    expect(() => oneFile({ html, scripts: new Map(), styles, hud: '' })).toThrow(
      'names /assets/mcp-app-a.js, which was not built',
    );
    expect(() =>
      oneFile({ html: html.replace('<title>v</title>', ''), scripts, styles, hud: '' }),
    ).toThrow('no <title>');
  });
});

describe('the HUD elements of the viewer', () => {
  it('are the button with the core, once', () => {
    expect(VIEWER_ELEMENTS).toEqual(['button']);
    const source = viewerHudSource();
    expect(source.match(/\/\/ >>> sakuga core/g)).toHaveLength(1);
    expect(source).toContain("fx.define('sakuga-button'");
    expect(source.trimEnd().endsWith(COMPONENT_END)).toBe(true);
  });

  it('keep the core only in the first of several', () => {
    const source = viewerHudSource(undefined, ['button', 'badge']);
    expect(source.match(/\/\/ >>> sakuga core/g)).toHaveLength(1);
    expect(source).toContain("fx.define('sakuga-badge'");
  });

  it('ships a smaller classic script that registers the button', () => {
    const script = viewerHudScript();
    expect(gzipSync(script).length).toBeLessThan(gzipSync(viewerHudSource()).length);
    const define = vi.fn();
    runInNewContext(script, { window: { SakugaFX: { Base: class {}, define } } });
    expect(define).toHaveBeenCalledExactlyOnceWith('sakuga-button', expect.any(Function));
  });
});
