import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

export const BUNDLE_REPORT = 'bundle-report.json';

export interface ReportedChunk {
  file: string;
  entry: boolean;
  modules: Record<string, number>;
}

export function bundleReport(outside = path.dirname(new URL(import.meta.url).pathname)): Plugin {
  return {
    name: 'my-home-bundle-report',
    apply: 'build',
    generateBundle(_options, bundle) {
      const chunks: ReportedChunk[] = [];
      for (const output of Object.values(bundle)) {
        if (output.type !== 'chunk') continue;
        const modules: Record<string, number> = {};
        for (const [id, rendered] of Object.entries(output.modules))
          modules[path.relative(outside, id)] = rendered.renderedLength;
        chunks.push({ file: output.fileName, entry: output.isEntry, modules });
      }
      writeFileSync(path.join(outside, BUNDLE_REPORT), `${JSON.stringify(chunks)}\n`);
    },
  };
}
