import { HomeModel, HomeSeed } from '@my-home/shared';
import { viewerScene } from '@my-home/shared/viewer';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import realHomeJson from '../../../../data/homes/home.json';
import realSeedJson from '../../../../data/homes/home.seed.json';
import type { SceneCanvasProps } from '../scene/SceneCanvas';
import type { Bridge, BridgeHandlers, Host, ToolResult } from './bridge';
import { createViewer } from './controller';
import { ViewerApp } from './ViewerApp';

let canvas: SceneCanvasProps | undefined;
vi.mock('../scene/SceneCanvas', async (original) => ({
  ...(await original<typeof import('../scene/SceneCanvas')>()),
  SceneCanvas: (props: SceneCanvasProps) => {
    canvas = props;
    return <div data-testid="picture" />;
  },
}));

const model = HomeModel.parse(structuredClone(realHomeJson));
const seed = HomeSeed.parse(structuredClone(realSeedJson));
const scene = viewerScene({
  model,
  placements: seed.placements.map((p) => ({
    ...p,
    roomId: null,
    mounting: p.mounting ?? 'floor',
    elevation: p.elevation ?? 0,
  })),
  openingParams: new Map(),
});

async function shown(
  context: Host['context'] = {
    displayMode: 'inline',
    availableDisplayModes: ['inline', 'fullscreen'],
  },
  answer: ToolResult = { structuredContent: scene as unknown as Record<string, unknown> },
) {
  let handlers: BridgeHandlers = {};
  const bridge: Bridge = {
    connect: () =>
      Promise.resolve({
        name: 'a host',
        version: '2',
        protocolVersion: 'p',
        serverTools: true,
        context,
      }),
    callTool: () => Promise.resolve(answer),
    updateModelContext: () => Promise.resolve(),
    requestDisplayMode: (mode) => Promise.resolve(mode),
    sizeChanged: () => {},
    close: () => {},
  };
  const viewer = createViewer((given) => {
    handlers = given;
    return bridge;
  });
  canvas = undefined;
  const view = render(<ViewerApp viewer={viewer} />);
  await act(() => viewer.start());
  return { viewer, host: () => handlers, root: view.container.querySelector('.mcp-view')! };
}

const rooms = () => within(screen.getByRole('group', { name: 'Rooms' }));
const pressed = () =>
  [...screen.getByRole('group', { name: 'Rooms' }).children]
    .filter((button) => button.getAttribute('pressed') === 'true')
    .map((button) => button.textContent);

describe("the MCP App's view", () => {
  it('draws the Apartment focus in tints, without editing, and a button per room', async () => {
    const { root } = await shown();
    expect(screen.getByTestId('picture')).toBeInTheDocument();
    expect(canvas).toMatchObject({
      textured: false,
      editable: false,
      rigView: { kind: 'cutaway' },
      backdrop: 'studio-light',
      touchAction: 'none',
    });
    expect(canvas?.beautifulChunk).toBeUndefined();
    expect(canvas?.toolbar).toBeUndefined();
    expect(
      [...screen.getByRole('group', { name: 'Rooms' }).children].map((b) => b.textContent),
    ).toEqual([
      'Whole apartment',
      'Stair hall',
      'Work room',
      'Bath room',
      'Kitchen',
      'Corridor',
      'Living room',
      'Boiler room',
      'Bed room',
    ]);
    expect(pressed()).toEqual(['Whole apartment']);
    expect(root).toHaveAttribute('data-phase', 'ready');
    expect(root).toHaveAttribute('data-focus', 'apartment');
    expect(root).toHaveAttribute('data-display', 'inline');
  });

  it("focuses a room on a press of its button, and on the host's input", async () => {
    const { root, host } = await shown();
    fireEvent.click(rooms().getByText('Kitchen'));
    expect(pressed()).toEqual(['Kitchen']);
    expect(root).toHaveAttribute('data-focus', 'souterrain-kitchen');
    act(() => host().toolInput?.({ roomId: 'souterrain-bed-room' }));
    expect(pressed()).toEqual(['Bed room']);
    fireEvent.click(rooms().getByText('Whole apartment'));
    expect(root).toHaveAttribute('data-focus', 'apartment');
  });

  it('shows the chip of a room whose floor is pressed, with Focus room', async () => {
    const { viewer, root } = await shown();
    const kitchen = viewer.getState().scene!.rooms.find((r) => r.id === 'souterrain-kitchen')!;
    act(() =>
      canvas!.pieces!.onSelectRoom!([
        kitchen.floor.labelAt[0],
        kitchen.floor.y,
        kitchen.floor.labelAt[2],
      ]),
    );
    const chip = within(screen.getByLabelText('Selected room'));
    expect(chip.getByText('Kitchen')).toBeInTheDocument();
    expect(root).toHaveAttribute('data-focus', 'apartment');
    fireEvent.click(chip.getByText('Focus room'));
    expect(root).toHaveAttribute('data-focus', 'souterrain-kitchen');
    act(() => canvas!.pieces!.onSelectRoom!([500, kitchen.floor.y, 500]));
    expect(screen.queryByLabelText('Selected room')).toBeNull();
  });

  it('selects a piece on a press: its chip and its highlight, and a room press clears it', async () => {
    const { viewer } = await shown();
    const fridge = 'souterrain-fridge-freezer-1';
    act(() => canvas!.handlers.onSelect(fridge));
    expect(screen.getByLabelText('Selected piece')).toHaveTextContent(
      viewer.getState().scene!.names.get(fridge)!,
    );
    expect(canvas!.furniture.filter((f) => f.selected).map((f) => f.id)).toEqual([fridge]);
    const door = viewer.getState().scene!.base.openings[0]!;
    act(() => canvas!.pieces!.onSelectPiece(door.id));
    expect(canvas!.pieces!.highlightId).toBe(door.id);
    expect(canvas!.furniture.filter((f) => f.selected)).toEqual([]);
    expect(screen.getByLabelText('Selected piece')).toHaveTextContent(door.name);
    const kitchen = viewer.getState().scene!.rooms.find((r) => r.id === 'souterrain-kitchen')!;
    act(() =>
      canvas!.pieces!.onSelectRoom!([
        kitchen.floor.labelAt[0],
        kitchen.floor.y,
        kitchen.floor.labelAt[2],
      ]),
    );
    expect(screen.queryByLabelText('Selected piece')).toBeNull();
    expect(canvas!.pieces!.highlightId).toBeUndefined();
    act(() => canvas!.handlers.onSelect(undefined));
    expect(screen.queryByLabelText('Selected piece')).toBeNull();
  });

  it('does not turn on one finger inline on a phone, and does in fullscreen', async () => {
    const { host } = await shown({
      displayMode: 'inline',
      availableDisplayModes: ['inline', 'fullscreen'],
      platform: 'mobile',
      deviceCapabilities: { touch: true },
      theme: 'dark',
    });
    expect(canvas).toMatchObject({ touch: true, touchAction: 'pan-y', backdrop: 'studio-dark' });
    await act(async () => {
      fireEvent.click(screen.getByText('Expand'));
      await Promise.resolve();
    });
    expect(canvas).toMatchObject({ touchAction: 'none' });
    expect(screen.getByText('Close')).toBeInTheDocument();
    act(() => host().hostContext?.({ displayMode: 'inline', availableDisplayModes: ['inline'] }));
    expect(screen.queryByText('Expand')).toBeNull();
    expect(screen.queryByText('Close')).toBeNull();
  });

  it('says what is wrong instead of a picture', async () => {
    const { root } = await shown(undefined, {
      content: [{ type: 'text', text: '{"code":"not-found","message":"Home x not found"}' }],
      isError: true,
    });
    expect(screen.getByRole('status')).toHaveTextContent('Home x not found');
    expect(screen.queryByTestId('picture')).toBeNull();
    expect(screen.queryByRole('group', { name: 'Rooms' })).toBeNull();
    expect(root).toHaveAttribute('data-phase', 'problem');
  });

  it('gives a report to paste, with the host and what it measured', async () => {
    await shown();
    fireEvent.click(screen.getByText('About this view'));
    const report = (
      screen.getByLabelText('About this view', { selector: 'textarea' }) as HTMLTextAreaElement
    ).value;
    expect(report).toContain('| Host | a host 2 |');
    expect(report).toContain('| Display modes offered | inline, fullscreen |');
    expect(report).toContain('| Renderer | no picture |');
    expect(report).toMatch(/\| Loading the scene \| \d+ ms \|/);
    fireEvent.click(screen.getByText('About this view'));
    expect(screen.queryByLabelText('About this view', { selector: 'textarea' })).toBeNull();
  });

  it('lets the picture go on teardown', async () => {
    const { root, host } = await shown();
    act(() => host().teardown?.());
    expect(screen.queryByTestId('picture')).toBeNull();
    expect(root).toHaveAttribute('data-phase', 'ended');
  });
});
