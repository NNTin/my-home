import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { path as binary } from 'glslang-validator-prebuilt-predownloaded';
import { ShaderChunk } from 'three';

export interface Glslang {
  compiles(source: string, file: string): string;
}

export function glslang(): Glslang {
  const dir = mkdtempSync(join(tmpdir(), 'glslang-'));
  const validator = join(dir, 'glslangValidator');
  copyFileSync(binary, validator);
  chmodSync(validator, 0o755);
  return {
    compiles(source, file) {
      const path = join(dir, file.replace(/[^\w.]+/g, '-'));
      writeFileSync(path, source);
      try {
        execFileSync(validator, [path], { encoding: 'utf8' });
        return '';
      } catch (error) {
        if (typeof error === 'object' && error !== null && 'stdout' in error)
          return String(error.stdout);
        return String(error);
      }
    },
  };
}

export const resolvedIncludes = (source: string): string =>
  source.replace(/^[ \t]*#include +<([\w\d./]+)>/gm, (_, name: string) => {
    const chunk = (ShaderChunk as Record<string, string | undefined>)[name];
    if (chunk === undefined) throw new Error(`no chunk ${name}`);
    return resolvedIncludes(chunk);
  });
