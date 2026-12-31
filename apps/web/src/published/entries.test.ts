// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { LAZY_CHUNKS } from './states';

const here = fileURLToPath(new URL('.', import.meta.url));

describe('the lazy chunks', () => {
  it('are every lazy entry, and each entry announces itself when it runs, on the page or in a worker', () => {
    const layers = readFileSync(join(here, '../../../../tools/eslint/layers.mjs'), 'utf8');
    const web = layers.slice(
      layers.indexOf("root: 'apps/web'"),
      layers.indexOf("root: 'apps/api'"),
    );
    const lazy = web.slice(web.indexOf('lazy: ['));
    const entries = [...lazy.matchAll(/'([\w-]+\/[\w-]+)'/g)].map((m) => m[1]!);
    const names: Record<string, string> = {
      'catalog-page/CatalogPage': 'catalog-page',
      'agent-spots/AgentSpotsPage': 'agent-spots-page',
      'piece-page/PiecePage': 'piece-page',
      'connect-page/ConnectPage': 'connect-page',
      'photos-panel/PhotosPanel': 'photos-panel',
      'mcp-app/main': 'mcp-app',
      'android-app/AndroidApp': 'android-app',
      'perf-measure/report': 'perf-report',
    };
    const chunks = entries.map((entry) => names[entry] ?? entry.split('/')[1]!);
    expect([...chunks].sort()).toEqual([...LAZY_CHUNKS].sort());
    for (const [index, entry] of entries.entries()) {
      const file = ['.ts', '.tsx']
        .map((ext) => join(here, '..', `${entry}${ext}`))
        .find((name) => existsSync(name));
      const source = file ? readFileSync(file, 'utf8') : '';
      expect(source, entry).toMatch(
        new RegExp(`\\bchunkLoaded(InWorker)?\\('${chunks[index]}'\\);`),
      );
    }
  });
});
