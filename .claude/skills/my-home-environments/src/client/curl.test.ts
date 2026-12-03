import { describe, expect, it } from 'vitest';
import { parseHeaderDump } from './curl';

describe('parseHeaderDump', () => {
  it('reads the status and location of the only response', () => {
    expect(
      parseHeaderDump(
        'HTTP/2 302\r\nlocation: https://auth.nntin.xyz/a?b=c\r\ncontent-length: 0\r\n\r\n',
      ),
    ).toEqual({ status: 302, location: 'https://auth.nntin.xyz/a?b=c' });
  });

  it('reads the last response after a 100 Continue', () => {
    expect(
      parseHeaderDump(
        'HTTP/1.1 100 Continue\r\n\r\nHTTP/1.1 201 Created\r\nContent-Type: x\r\n\r\n',
      ),
    ).toEqual({ status: 201, location: null });
  });

  it('has no status without a status line', () => {
    expect(parseHeaderDump('')).toEqual({ status: null, location: null });
  });
});
