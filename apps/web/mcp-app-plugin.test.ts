import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { gzipSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  elementFindings,
  FIBER_CANVAS,
  FIBER_REGISTERS_ALL,
  oneFile,
  threeElements,
  VIEWER_ELEMENTS,
  viewerHudScript,
  viewerHudSource,
  withoutAllOfThree,
} from './mcp-app-plugin';
import { WEB_THREE } from './src/controls/elements';
import { VIEWER_THREE } from './src/mcp-app/elements';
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

describe("three's classes in the viewer", () => {
  const canvas = createRequire(import.meta.url)
    .resolve('@react-three/fiber')
    .replace(/[^/\\]+$/, 'react-three-fiber.esm.js');

  it("takes out of fiber's Canvas the one line that registers all of three", () => {
    expect(canvas).toMatch(FIBER_CANVAS);
    const code = readFileSync(canvas, 'utf8');
    const without = withoutAllOfThree(code);
    expect(without).not.toContain('extend(THREE)');
    expect(without).toHaveLength(code.length - FIBER_REGISTERS_ALL.length);
  });

  it('fails when the line is not there, or is there twice', () => {
    expect(() => withoutAllOfThree('extend(objects);')).toThrow('no longer registers three');
    expect(() => withoutAllOfThree(FIBER_REGISTERS_ALL.repeat(2))).toThrow(
      'no longer registers three',
    );
  });

  it('reads the elements a module draws, of three only', () => {
    const code =
      '_jsxs("group", { children: [/* @__PURE__ */ _jsx("mesh", {}), jsx("div", {})] });' +
      'React.createElement("ringGeometry", null); jsxDEV(\'lineLoop\', {});' +
      '_jsx("primitive", { object }); _jsx(Mesh, {}); call("mesh");';
    expect(threeElements(code)).toEqual(['Group', 'LineLoop', 'Mesh', 'RingGeometry']);
  });

  it('names an element that is drawn and not listed, and one that is listed and not drawn', () => {
    expect(elementFindings(['Group', 'Mesh'], ['Mesh', 'Group'])).toEqual([]);
    expect(elementFindings(['Group', 'Mesh'], ['Group', 'Points'])).toEqual([
      'src/mcp-app/elements.ts lists Points, which the viewer draws nowhere',
      'the viewer draws <Mesh>, which src/mcp-app/elements.ts does not list',
    ]);
  });

  it('names the list of the build it checks', () => {
    expect(elementFindings(['Mesh'], ['Points'], 'src/controls/elements.ts')).toEqual([
      'src/controls/elements.ts lists Points, which the viewer draws nowhere',
      'the viewer draws <Mesh>, which src/controls/elements.ts does not list',
    ]);
  });

  it('lists each class under the name fiber looks it up by', () => {
    for (const [name, value] of Object.entries({ ...VIEWER_THREE, ...WEB_THREE }))
      expect(value).toBe(THREE[name as keyof typeof THREE]);
  });
});
