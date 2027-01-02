import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocateOptions } from '../android-measure/locate/locate-run';
import { buildHome } from '../builder/buildHome';
import { furniture } from '../catalog/furniture';
import { createContext } from '../editor/operations';
import { useClockOutlet } from '../hud/clockOutlet';
import { mockHome, testGeneratedImage, testPhoto } from '../test/fixtures';
import type { RenderModel } from '../photos/modelRender';
import type { PictureSource } from './useModelPicture';
import { fakeTime, pass } from '../test/time';
import { NO_PICTURE } from './arPhoto';
import type { Figure } from './figure';
import { minimapLevels } from './minimap';
import { useWalk, type Walk } from './useWalk';
import { WalkHud, type WalkView } from './WalkHud';
import { buildWalkWorld, EYE_HEIGHT } from './world';
import { discardPhoto } from '../test/ask';
import { TRACK_INTERVAL_MS } from './figureFeed';

const locate = vi.hoisted(() => vi.fn<(options: LocateOptions) => Promise<unknown>>());

vi.mock('../live/live-share', () => ({ WalkShare: () => <i data-testid="sharing" /> }));
vi.mock('../android-measure/locate/android-locate', () => ({ default: locate }));
vi.mock('./arJpeg', () => ({
  jpegOf: vi.fn(async () => new Blob(['jpeg'], { type: 'image/jpeg' })),
}));

fakeTime();

const world = buildWalkWorld(mockHome, buildHome(mockHome));
const { plans } = createContext(mockHome, furniture);
const mapLevels = minimapLevels(buildHome(mockHome), plans, 'souterrain');
const start: Figure = { x: 0.5, z: 0, y: -1.2, levelId: 'souterrain', yaw: 0, pitch: 0 };
const tracked: Figure = { ...start, x: 1.5, z: -0.75, yaw: 0.6, pitch: -0.2 };

type Api = Parameters<typeof WalkHud>[0]['api'];
const upload = vi.fn<Api['upload']>(() => Promise.reject(new Error('no upload in this test')));
const api: Api = { upload, update: vi.fn<Api['update']>() };
const renderModel = vi.fn<RenderModel>();
const renders = { upload: vi.fn<PictureSource['api']['upload']>() };
const pictures: PictureSource = { render: renderModel, api: renders };
const trackedPose = {
  position: { x: 1.5, y: start.y + EYE_HEIGHT, z: -0.75 },
  yaw: 0.6,
  pitch: -0.2,
  fovH: 1.1,
};
const picture = (width: number, height: number): ImageData => ({
  width,
  height,
  data: new Uint8ClampedArray(width * height * 4),
  colorSpace: 'srgb',
});
const harness: { walk?: Walk } = {};

function Clock() {
  const outlet = useClockOutlet();
  return outlet && createPortal(<button type="button">Scene time</button>, outlet);
}

function Harness() {
  const walk = useWalk(world, start, true);
  useEffect(() => {
    harness.walk = walk;
  });
  const [view, setView] = useState<WalkView>('first');
  return (
    <>
      <Clock />
      <WalkHud
        homeId="mock-home"
        walk={walk}
        describe={(figure) => `Hallway · x ${figure.x.toFixed(2)}`}
        view={view}
        onView={setView}
        onExit={() => undefined}
        api={api}
        pictures={pictures}
        roomIdOf={() => 'souterrain-hallway'}
        sensors
        map={{ levels: mapLevels, groundLevelId: 'souterrain', photos: [], onPlace: () => true }}
      />
    </>
  );
}

const hud = () => screen.getByTestId('walk-hud');
const pad = () => screen.queryByRole('application', { name: 'Movement pad' });
const mapFigure = () => document.querySelector('.walk-map-svg .map-figure');
const where = () => screen.getByRole('status', { name: 'Figure location' });
const figure = () => harness.walk?.figureRef.current;
const frames = (count = 8) => act(() => pass(count * 16));
const follow = async (to: Figure, options: LocateOptions) => {
  await act(() => pass(TRACK_INTERVAL_MS));
  act(() => options.onPose?.(to));
};

async function automatic() {
  let finish: (run: unknown) => void = () => undefined;
  locate.mockReturnValue(new Promise((resolve) => (finish = resolve)));
  const view = render(<Harness />);
  expect(pad()).toBeInTheDocument();
  fireEvent.click(await screen.findByRole('radio', { name: /Automatic/ }));
  await waitFor(() => expect(locate).toHaveBeenCalledTimes(1));
  const options = locate.mock.calls[0]?.[0];
  if (!options) throw new Error('Automatic did not start');
  return { options, view, finish: (run: unknown) => act(async () => finish(run)) };
}

describe('WalkHud in Automatic', () => {
  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => 'blob:preview');
    URL.revokeObjectURL = vi.fn();
    vi.stubGlobal('navigator', {
      ...navigator,
      xr: { isSessionSupported: vi.fn(async () => true), addEventListener: vi.fn() },
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    locate.mockReset();
    renderModel.mockReset();
    renders.upload.mockReset();
    sessionStorage.clear();
  });

  it('shows Pad’s HUD over the camera, without the joystick', async () => {
    const { options, finish } = await automatic();
    expect(options.root).toBe(hud());
    expect(hud()).toHaveAttribute('data-moving', 'automatic');
    const shown = within(hud());
    expect(shown.getByRole('button', { name: 'Exit to Orbit' })).toBeInTheDocument();
    expect(shown.getByRole('button', { name: 'Walk options' })).toBeInTheDocument();
    expect(shown.getByRole('radiogroup', { name: 'Moving' })).toBeInTheDocument();
    expect(shown.getByRole('status', { name: 'Figure location' })).toBeInTheDocument();
    expect(shown.getByRole('button', { name: /^Map of / })).toBeInTheDocument();
    expect(shown.getByRole('button', { name: 'Scene time' })).toBeInTheDocument();
    expect(shown.getByRole('button', { name: 'Overview' })).toBeInTheDocument();
    expect(shown.getByRole('button', { name: 'Take photo' })).toBeInTheDocument();
    expect(hud()).toContainElement(options.overlay);
    expect(pad()).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Drag to look around')).not.toBeInTheDocument();
    await finish({ outcome: { error: null } });
    expect(hud()).toHaveAttribute('data-moving', 'manual');
    expect(pad()).toBeInTheDocument();
    expect(screen.getByLabelText('Drag to look around')).toBeInTheDocument();
  });

  it('moves the figure, the minimap and the place with the tracked pose', async () => {
    const { options, finish } = await automatic();
    await follow(tracked, options);
    expect(hud()).toHaveAttribute('data-x', '1.50');
    expect(hud()).toHaveAttribute('data-z', '-0.75');
    expect(hud()).toHaveAttribute('data-yaw', '0.600');
    expect(hud()).toHaveAttribute('data-pitch', '-0.200');
    expect(mapFigure()).toHaveAttribute('data-x', '1.50');
    expect(mapFigure()).toHaveAttribute('data-z', '-0.75');
    expect(where()).toHaveTextContent('x 1.50');
    await follow({ ...tracked, x: 2.25 }, options);
    expect(mapFigure()).toHaveAttribute('data-x', '2.25');
    expect(where()).toHaveTextContent('x 2.25');
    await finish({ outcome: { error: null }, last: { ...tracked, x: 2.25 } });
    await frames();
    expect(figure()).toMatchObject({ x: 2.25, z: -0.75, yaw: 0.6 });
    expect(hud()).toHaveAttribute('data-x', '2.25');
  });

  it('ends the session when Pad is chosen in the switch', async () => {
    const { options, finish } = await automatic();
    await follow(tracked, options);
    fireEvent.click(screen.getByRole('radio', { name: /Pad/ }));
    expect(options.scope.ended).toBe(true);
    await finish({ outcome: { error: null } });
    expect(hud()).toHaveAttribute('data-moving', 'manual');
    expect(pad()).toBeInTheDocument();
    expect(figure()).toMatchObject({ x: 1.5, z: -0.75 });
  });

  it('ends the session first, then switches to the overview', async () => {
    const { options, finish } = await automatic();
    fireEvent.click(screen.getByRole('button', { name: 'Overview' }));
    expect(options.scope.ended).toBe(true);
    expect(screen.queryByRole('button', { name: 'First person' })).not.toBeInTheDocument();
    await finish({ outcome: { error: null } });
    expect(await screen.findByRole('button', { name: 'First person' })).toBeInTheDocument();
    expect(hud()).toHaveAttribute('data-moving', 'manual');
  });

  it('ends the session when the HUD goes, as on Orbit', async () => {
    const { options, view } = await automatic();
    view.unmount();
    expect(options.scope.ended).toBe(true);
  });

  it('takes the photo from the session’s camera, at the tracked pose', async () => {
    upload.mockImplementation(() => new Promise(() => undefined));
    const { options, finish } = await automatic();
    await follow(tracked, options);
    fireEvent.click(screen.getByRole('button', { name: 'Take photo' }));
    expect(screen.getByRole('button', { name: 'Take photo' })).toBeDisabled();
    expect(document.querySelector('sakuga-shutter')).toHaveAttribute('busy');
    act(() => options.onPose?.({ ...tracked, x: 3 }));
    act(() => options.photos?.frame(() => ({ image: picture(640, 480), fovH: 1.1 })));
    await screen.findByLabelText('Note');
    await follow({ ...tracked, x: 3 }, options);
    fireEvent.click(screen.getByRole('button', { name: 'Save photo' }));
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
    expect(upload.mock.calls[0]?.[1].pose).toEqual({
      position: { x: 1.5, y: start.y + EYE_HEIGHT, z: -0.75 },
      yaw: 0.6,
      pitch: -0.2,
      fovH: 1.1,
    });
    await finish({ outcome: { error: null }, last: { ...tracked, x: 3 } });
    expect(figure()).toMatchObject({ x: 1.5 });
  });

  const arPhoto = async () => {
    upload.mockImplementation(async (_home, meta) =>
      testPhoto({
        pose: meta.pose,
        image: { contentType: 'image/webp', width: 640, height: 480, byteSize: 1 },
      }),
    );
    const session = await automatic();
    await follow(tracked, session.options);
    fireEvent.click(screen.getByRole('button', { name: 'Take photo' }));
    act(() => session.options.photos?.frame(() => ({ image: picture(640, 480), fovH: 1.1 })));
    await screen.findByLabelText('Note');
    act(() => session.options.onPose?.({ ...tracked, x: 3 }));
    fireEvent.click(screen.getByRole('button', { name: 'Save photo' }));
    return session;
  };

  it('renders the model from the tracked pose and the session’s field of view, while the session runs', async () => {
    renderModel.mockImplementation(async () => {
      expect(upload).toHaveBeenCalledTimes(1);
      return new Blob(['render']);
    });
    renders.upload.mockResolvedValue(
      testGeneratedImage({ kind: 'model-render', generator: 'my-home' }),
    );
    const { options, finish } = await arPhoto();
    await screen.findByText(/model's picture from here is kept/);
    expect(renderModel.mock.calls[0]?.[0]).toEqual({
      pose: trackedPose,
      roll: 0,
      fovH: 1.1,
      aspect: 4 / 3,
      width: 1440,
      height: 1080,
    });
    expect(renders.upload.mock.calls[0]?.[1].params).toMatchObject({
      photoId: 'photo-1',
      pose: trackedPose,
      viewport: '1440x1080',
    });
    expect(options.scope.ended).toBe(false);
    expect(hud()).toHaveAttribute('data-moving', 'automatic');
    await finish({ outcome: { error: null } });
  });

  it('keeps the photo and the session when the render fails', async () => {
    renderModel.mockRejectedValue(new Error('context lost'));
    const { options, finish } = await arPhoto();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /model's picture of the photo was not kept\. The photo is saved\./,
    );
    expect(screen.getByText('Photo saved')).toBeInTheDocument();
    expect(upload).toHaveBeenCalledTimes(1);
    expect(renders.upload).not.toHaveBeenCalled();
    expect(options.scope.ended).toBe(false);
    expect(hud()).toHaveAttribute('data-moving', 'automatic');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await follow({ ...tracked, x: 3 }, options);
    expect(hud()).toHaveAttribute('data-x', '3.00');
    await finish({ outcome: { error: null } });
  });

  it('follows the phone again once the photo is put away', async () => {
    const { options, finish } = await automatic();
    await follow(tracked, options);
    fireEvent.click(screen.getByRole('button', { name: 'Take photo' }));
    act(() => options.photos?.frame(() => ({ image: picture(640, 480), fovH: 1.1 })));
    await screen.findByLabelText('Note');
    await discardPhoto();
    await follow({ ...tracked, x: 3 }, options);
    expect(hud()).toHaveAttribute('data-x', '3.00');
    expect(screen.getByRole('button', { name: 'Take photo' })).toBeEnabled();
    await finish({ outcome: { error: null } });
  });

  it('says so when the session gives no picture, and keeps following', async () => {
    const { options, finish } = await automatic();
    fireEvent.click(screen.getByRole('button', { name: 'Take photo' }));
    act(() => options.photos?.frame(() => null));
    expect(await screen.findByText(`No photo: ${NO_PICTURE}`)).toHaveAttribute('role', 'status');
    expect(screen.getByRole('button', { name: 'Take photo' })).toBeEnabled();
    expect(document.querySelector('sakuga-shutter')).not.toHaveAttribute('busy');
    await follow(tracked, options);
    expect(hud()).toHaveAttribute('data-x', '1.50');
    await finish({ outcome: { error: null } });
  });
});
