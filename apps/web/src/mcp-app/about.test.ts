import { describe, expect, it } from 'vitest';
import { aboutMarkdown } from './about';

describe('the report "About this view" (aboutMarkdown)', () => {
  it('states the texture files that loaded and failed', () => {
    const report = aboutMarkdown(
      undefined,
      {},
      {},
      {
        renderer: 'SwiftShader',
        pixelRatio: 1,
        canvas: [640, 480],
        frameMs: 12.4,
        textures: { loaded: 3, failed: 0 },
      },
    );
    expect(report).toContain('| Texture files | 3 loaded, 0 failed |');
    expect(report).toContain('| A frame (median) | 12 ms |');
    expect(aboutMarkdown(undefined, {}, {}, undefined)).toContain('| Texture files | no picture |');
  });
});
