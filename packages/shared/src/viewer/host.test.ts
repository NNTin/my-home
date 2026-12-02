import { describe, expect, it } from 'vitest';
import { HostContext, HostInitialized, HostMessage, HostToolResult, ToolProblem } from './host';

describe('what a host tells the viewer', () => {
  it('keeps the context it understands and drops a value it does not, without failing', () => {
    expect(
      HostContext.parse({
        theme: 'sepia',
        displayMode: 'fullscreen',
        availableDisplayModes: 'all',
        platform: 'watch',
        containerDimensions: { width: 400, maxHeight: 600 },
        deviceCapabilities: { touch: true },
        safeAreaInsets: { top: 0 },
        locale: 'en-GB',
      }),
    ).toEqual({
      displayMode: 'fullscreen',
      containerDimensions: { width: 400, maxHeight: 600 },
      deviceCapabilities: { touch: true },
      locale: 'en-GB',
    });
    expect(HostContext.parse({})).toEqual({});
  });

  it('takes an answer to the handshake with or without what a host may leave out', () => {
    expect(HostInitialized.parse({})).toEqual({});
    expect(
      HostInitialized.parse({
        protocolVersion: '2026-01-26',
        hostInfo: { name: 'a host' },
        hostCapabilities: { serverTools: {} },
        hostContext: { theme: 'dark' },
      }),
    ).toMatchObject({ hostInfo: { name: 'a host' }, hostContext: { theme: 'dark' } });
  });

  it('reads a message, a tool result and a tool problem, and refuses what is none', () => {
    expect(HostMessage.safeParse({ jsonrpc: '2.0', method: 'ping', id: 1 }).success).toBe(true);
    expect(HostMessage.safeParse({ jsonrpc: '1.0', method: 'ping' }).success).toBe(false);
    expect(HostMessage.safeParse('text').success).toBe(false);
    expect(
      HostToolResult.parse({
        content: [{ type: 'image', data: 'AAAA' }],
        isError: false,
        _meta: {},
      }),
    ).toMatchObject({ content: [{ type: 'image' }], isError: false });
    expect(ToolProblem.safeParse({ code: 'not-found', message: 'No such room' }).success).toBe(
      true,
    );
    expect(ToolProblem.safeParse({ contract: 1 }).success).toBe(false);
  });
});
