import { Writable } from 'node:stream';
import type { Io } from './exit';

export interface CapturedIo extends Io {
  readonly output: () => string;
  readonly errors: () => string;
}

export function captureIo(): CapturedIo {
  let out = '';
  let err = '';
  const stdout = new Writable({
    write(chunk: Buffer, _encoding, done) {
      out += chunk.toString();
      done();
    },
  });
  return {
    out: (text) => (out += text),
    err: (text) => (err += text),
    stdout,
    output: () => out,
    errors: () => err,
  };
}
