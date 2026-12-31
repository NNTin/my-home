import { describe, expect, it } from 'vitest';
import { parseEnvironment } from './environment';

describe('the environment a script is pointed at', () => {
  it('takes the preview at its public host, or at the edge of a cluster on this machine', () => {
    expect(parseEnvironment('preview', ['preview'], { PREVIEW_HOST: 'p.example' })).toEqual({
      env: 'preview',
      host: 'p.example',
      base: 'https://p.example',
    });
    expect(
      parseEnvironment('preview', ['preview'], {
        PREVIEW_HOST: 'p.example',
        PREVIEW_BASE: 'http://localhost:8081',
      }),
    ).toEqual({ env: 'preview', host: 'localhost:8081', base: 'http://localhost:8081' });
  });

  it('refuses a preview base that is not an origin, and a preview without a host or base', () => {
    for (const base of ['localhost:8081', 'ftp://localhost', 'http://localhost:8081/api'])
      expect(() => parseEnvironment('preview', ['preview'], { PREVIEW_BASE: base })).toThrow(
        /PREVIEW_BASE is the origin/,
      );
    expect(() => parseEnvironment('preview', ['preview'], {})).toThrow(/PREVIEW_BASE to its edge/);
  });
});
