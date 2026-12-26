import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { brotliCompressSync, constants } from 'node:zlib';
import type { Plugin } from 'vite';

export const PRECOMPRESSED = /^assets\/[^/]+\.(?:js|css)$/;

export function brotli(source: string | Uint8Array): Buffer {
  const bytes = typeof source === 'string' ? Buffer.from(source) : Buffer.from(source);
  return brotliCompressSync(bytes, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
      [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length,
    },
  });
}

export function precompressed(): Plugin {
  return {
    name: 'my-home-precompressed',
    apply: 'build',
    writeBundle(options, bundle) {
      if (!options.dir) throw new Error('the build has no output directory to precompress');
      for (const output of Object.values(bundle)) {
        if (!PRECOMPRESSED.test(output.fileName)) continue;
        const source = output.type === 'chunk' ? output.code : output.source;
        writeFileSync(path.join(options.dir, `${output.fileName}.br`), brotli(source));
      }
    },
  };
}
