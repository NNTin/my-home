import { spawn } from 'node:child_process';
import { Writable } from 'node:stream';

export type ToolResult = { readonly code: number } | { readonly missing: string };

export type Tool = (
  command: string,
  args: readonly string[],
  out: { readonly stdout: Writable; readonly stderr: Writable },
) => Promise<ToolResult>;

export const runTool: Tool = (command, args, out) =>
  new Promise((resolve) => {
    const child = spawn(command, [...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.pipe(out.stdout, { end: false });
    child.stderr.pipe(out.stderr, { end: false });
    child.on('error', (error) => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') resolve({ missing: command });
      else resolve({ code: 1 });
    });
    child.on('close', (code) => resolve({ code: code ?? 1 }));
  });

export function textSink(write: (text: string) => void): Writable {
  return new WritableText(write);
}

class WritableText extends Writable {
  private readonly sink: (text: string) => void;

  constructor(sink: (text: string) => void) {
    super();
    this.sink = sink;
  }

  override _write(chunk: Buffer, _encoding: BufferEncoding, done: () => void): void {
    this.sink(chunk.toString());
    done();
  }
}
