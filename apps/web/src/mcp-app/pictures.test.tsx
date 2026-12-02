import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Bridge, BridgeHandlers, Host, ToolResult } from './bridge';
import {
  APP,
  createPictures,
  heldText,
  imageBytes,
  MESSAGES,
  picturesOf,
  problemOf,
  type Picture,
} from './pictures';
import { PicturesApp } from './PicturesApp';

const HOST: Host = {
  name: 'a host',
  version: '1',
  protocolVersion: '2026-01-26',
  serverTools: true,
  context: { theme: 'dark' },
};

const image = (data: string, mimeType = 'image/jpeg') => ({ type: 'image', data, mimeType });
const captured = (...labels: string[]): ToolResult => ({
  content: [
    ...labels.map((_, index) => image(btoa(`picture ${index}`))),
    { type: 'text', text: '{}' },
  ],
  structuredContent: { images: labels.map((label, index) => ({ index, label })) },
});

function harness(connected: Promise<Host> = Promise.resolve(HOST)) {
  let handlers: BridgeHandlers = {};
  const sizes: [number, number][] = [];
  const apps: unknown[] = [];
  const closed = vi.fn();
  const bridge: Bridge = {
    connect: (app) => {
      apps.push(app);
      return connected;
    },
    callTool: () => Promise.reject(new Error('the pictures call no tool')),
    updateModelContext: () => Promise.reject(new Error('the pictures tell the model nothing')),
    requestDisplayMode: () => Promise.reject(new Error('the pictures ask for no display mode')),
    sizeChanged: (width, height) => void sizes.push([width, height]),
    close: closed,
  };
  const pictures = createPictures((given) => {
    handlers = given;
    return bridge;
  });
  return { pictures, handlers: () => handlers, sizes, apps, closed };
}

afterEach(cleanup);

describe('the pictures of an answer (picturesOf)', () => {
  it('are its image content, in order, each with the label its JSON states', () => {
    expect(picturesOf(captured('The Kitchen in 3D', 'From above'))).toEqual([
      { mimeType: 'image/jpeg', data: btoa('picture 0'), label: 'The Kitchen in 3D' },
      { mimeType: 'image/jpeg', data: btoa('picture 1'), label: 'From above' },
    ]);
    expect(picturesOf({ content: [image('AAAA', 'image/png')], structuredContent: {} })).toEqual([
      { mimeType: 'image/png', data: 'AAAA', label: '' },
    ]);
  });

  it('leave out what is no picture a canvas can take', () => {
    expect(
      picturesOf({
        content: [
          { type: 'text', text: 'words' },
          image('AAAA', 'image/svg+xml'),
          image('', 'image/png'),
          { type: 'image', mimeType: 'image/png' },
          { type: 'resource_link' },
        ],
      }),
    ).toEqual([]);
    expect(picturesOf({})).toEqual([]);
  });

  it("are taken from the answer's metadata when a host passes on no image content", () => {
    const beside = { 'my-home/pictures': [{ mimeType: 'image/jpeg', data: 'BBBB' }] };
    const structuredContent = { images: [{ index: 0, label: 'The Kitchen in 3D' }] };
    expect(
      picturesOf({ content: [{ type: 'text', text: '{}' }], structuredContent, _meta: beside }),
    ).toEqual([{ mimeType: 'image/jpeg', data: 'BBBB', label: 'The Kitchen in 3D' }]);
    expect(
      picturesOf({ content: [image('AAAA')], structuredContent, _meta: beside }).map(
        (picture) => picture.data,
      ),
    ).toEqual(['AAAA']);
    expect(picturesOf({ _meta: { 'my-home/pictures': 'no list' } })).toEqual([]);
    expect(picturesOf({ _meta: { 'my-home/pictures': [null, { data: 'A' }] } })).toEqual([]);
  });

  it('decodes base64 to the bytes of the picture', () => {
    expect([...imageBytes(btoa('\xff\xd8\xff'))]).toEqual([0xff, 0xd8, 0xff]);
  });
});

describe('what the view says without a picture', () => {
  it("is the tool's own sentence for an error, and what the answer held otherwise", () => {
    const limited = {
      isError: true,
      content: [{ type: 'text', text: '{"code":"limited","message":"Too many calls"}' }],
    };
    expect(problemOf(limited)).toBe('Too many calls');
    expect(problemOf({ isError: true, content: [{ type: 'text', text: 'plain words' }] })).toBe(
      'plain words',
    );
    expect(problemOf({ isError: true })).toBe(MESSAGES.failed);
    expect(heldText({ content: [{ type: 'text', text: '{}' }] })).toBe(
      'The answer held no picture: it held text.',
    );
    expect(heldText({})).toBe('The answer held no picture: it held no content.');
  });
});

describe('the pictures view (createPictures)', () => {
  it('connects under its own name, waits, and shows the pictures of the tool result', async () => {
    const { pictures, handlers, apps } = harness();
    expect(pictures.getState()).toMatchObject({ phase: 'waiting', message: MESSAGES.waiting });
    await pictures.start();
    expect(apps).toEqual([APP]);
    expect(pictures.getState().context).toEqual({ theme: 'dark' });
    const told = vi.fn();
    pictures.subscribe(told);
    handlers().toolResult!(captured('The Kitchen in 3D'));
    expect(pictures.getState()).toMatchObject({ phase: 'shown', message: '' });
    expect(pictures.getState().pictures.map((p) => p.label)).toEqual(['The Kitchen in 3D']);
    expect(told).toHaveBeenCalledTimes(1);
  });

  it('takes a result that arrives before the host answered the connection', async () => {
    let answer: (host: Host) => void = () => {};
    const { pictures, handlers } = harness(new Promise((resolve) => (answer = resolve)));
    const starting = pictures.start();
    handlers().toolResult!(captured('Early'));
    answer(HOST);
    await starting;
    expect(pictures.getState()).toMatchObject({ phase: 'shown', context: { theme: 'dark' } });
  });

  it('says why there is no picture: an error, an answer without one, a cancelled call', async () => {
    const { pictures, handlers } = harness();
    await pictures.start();
    handlers().toolCancelled!('the person stopped it');
    expect(pictures.getState()).toMatchObject({ phase: 'problem', message: MESSAGES.cancelled });
    handlers().toolResult!({ content: [{ type: 'text', text: '{}' }], structuredContent: {} });
    expect(pictures.getState().message).toBe('The answer held no picture: it held text.');
    handlers().toolResult!({
      isError: true,
      content: [{ type: 'text', text: '{"code":"unavailable","message":"Not right now"}' }],
    });
    expect(pictures.getState()).toMatchObject({ phase: 'problem', message: 'Not right now' });
    handlers().toolResult!(captured('Again'));
    handlers().toolCancelled!(undefined);
    expect(pictures.getState().phase).toBe('shown');
  });

  it('lets the pictures go on teardown, reports its size and closes the bridge', async () => {
    const { pictures, handlers, sizes, closed } = harness();
    await pictures.start();
    handlers().toolResult!(captured('One'));
    pictures.resized(640, 500);
    expect(sizes).toEqual([[640, 500]]);
    handlers().teardown!();
    expect(pictures.getState()).toMatchObject({ phase: 'ended', pictures: [] });
    pictures.dispose();
    expect(closed).toHaveBeenCalledTimes(1);
    handlers().toolResult!(captured('Late'));
    expect(pictures.getState().phase).toBe('ended');
  });

  it('says the connection ended when the host does not answer', async () => {
    const { pictures } = harness(Promise.reject(new Error('no host')));
    await pictures.start();
    expect(pictures.getState()).toMatchObject({ phase: 'problem', message: MESSAGES.ended });
  });
});

describe('the pictures on the page (PicturesApp)', () => {
  const bitmap = (width: number, height: number) =>
    ({ width, height, close: vi.fn() }) as unknown as ImageBitmap;

  it('draws a canvas of its own size per picture, with its label', async () => {
    const { pictures, handlers } = harness();
    const decoded: Picture[] = [];
    const decode = (picture: Picture) => {
      decoded.push(picture);
      return Promise.resolve(bitmap(768, 576));
    };
    const { container } = render(<PicturesApp pictures={pictures} decode={decode} />);
    expect(container.querySelector('.mcp-view')).toHaveAttribute('data-phase', 'waiting');
    expect(screen.getByRole('status')).toHaveTextContent(MESSAGES.waiting);
    await act(async () => {
      await pictures.start();
      handlers().toolResult!(captured('The Kitchen in 3D', 'From above'));
    });
    const view = container.querySelector('.mcp-view')!;
    expect(view).toHaveAttribute('data-phase', 'shown');
    expect(view).toHaveAttribute('data-view', 'pictures');
    expect(view).toHaveAttribute('data-theme', 'dark');
    const canvases = [...container.querySelectorAll('canvas')];
    expect(canvases).toHaveLength(2);
    await vi.waitFor(() => expect(canvases.map((c) => c.dataset.shot)).toEqual(['drawn', 'drawn']));
    expect(canvases.map((c) => [c.width, c.height])).toEqual([
      [768, 576],
      [768, 576],
    ]);
    expect(decoded.map((p) => p.label)).toEqual(['The Kitchen in 3D', 'From above']);
    expect(screen.getByRole('img', { name: 'The Kitchen in 3D' })).toBe(canvases[0]);
    expect(screen.getByText('From above')).toBeInTheDocument();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('says so when a picture cannot be decoded, and shows the problem of an answer', async () => {
    const { pictures, handlers } = harness();
    const { container } = render(
      <PicturesApp pictures={pictures} decode={() => Promise.reject(new Error('no image'))} />,
    );
    await act(async () => {
      await pictures.start();
      handlers().toolResult!(captured('Broken'));
    });
    await vi.waitFor(() =>
      expect(container.querySelector('canvas')).toHaveAttribute('data-shot', 'failed'),
    );
    expect(screen.getByRole('status')).toHaveTextContent('This picture could not be shown.');
    act(() => handlers().toolResult!({ isError: true, content: [{ type: 'text', text: 'No' }] }));
    expect(container.querySelector('canvas')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('No');
  });
});
