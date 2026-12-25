import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildHome } from '../builder/buildHome';
import type { RenderModel } from '../photos/modelRender';
import { mockHome, testGeneratedImage, testPhoto } from '../test/fixtures';
import { fakeTime } from '../test/time';
import type { Figure } from './figure';
import type { PictureSource } from './useModelPicture';
import { useWalk, type Walk } from './useWalk';
import { WalkHud, type WalkView } from './WalkHud';
import { buildWalkWorld } from './world';

fakeTime();

const world = buildWalkWorld(mockHome, buildHome(mockHome));
const start: Figure = { x: 0.5, z: 0, y: -1.2, levelId: 'souterrain', yaw: 0, pitch: 0 };
const rad = (degrees: number) => (degrees * Math.PI) / 180;

type Api = Parameters<typeof WalkHud>[0]['api'];

function withModel() {
  const order: string[] = [];
  const api = {
    upload: vi.fn<Api['upload']>(async (_home, meta) => {
      order.push('photo');
      return testPhoto({ pose: meta.pose });
    }),
    update: vi.fn<Api['update']>(async (id, body) =>
      testPhoto({ id, ...(body.pose && { pose: body.pose }) }),
    ),
  };
  const renderModel = vi.fn<RenderModel>(async () => {
    order.push('render');
    return new Blob(['render'], { type: 'image/jpeg' });
  });
  let made = 0;
  const upload = vi.fn<PictureSource['api']['upload']>(async (_home, meta) => {
    order.push('model-render');
    made += 1;
    return testGeneratedImage({
      id: `ai-00000000-0000-4000-8000-00000000000${made}`,
      kind: 'model-render',
      generator: 'my-home',
      params: meta.params ?? {},
    });
  });
  const onKept = vi.fn();
  const pictures: PictureSource = { render: renderModel, api: { upload }, onKept };
  return { api, renderModel, upload, onKept, pictures, order };
}

const harness: { walk?: Walk } = {};
const moveFigureAway = () => act(() => harness.walk?.place({ ...start, x: 1.5, yaw: 1 }));

function Harness({
  api,
  pictures,
  onSaved,
}: {
  api: Api;
  pictures: PictureSource;
  onSaved?: () => void;
}) {
  const walk = useWalk(world, start, true);
  useEffect(() => {
    harness.walk = walk;
  });
  const [view, setView] = useState<WalkView>('first');
  return (
    <WalkHud
      homeId="mock-home"
      walk={walk}
      describe={() => 'Hallway'}
      view={view}
      onView={setView}
      onExit={() => undefined}
      api={api}
      pictures={pictures}
      roomIdOf={() => 'souterrain-hallway'}
      {...(onSaved && { onSaved })}
      sensors
    />
  );
}

const takePhoto = async () => {
  const shutter = screen.getByLabelText('Take photo');
  fireEvent.click(shutter);
  fireEvent.change(shutter, { target: { files: [new File(['x'], 'photo.jpg')] } });
  await screen.findByLabelText('Note');
};
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save photo' }));
const modelKept = () => screen.findByText(/model's picture from here is kept/);
const photoPose = (model: ReturnType<typeof withModel>) => {
  const meta = model.api.upload.mock.calls[0]?.[1];
  if (!meta) throw new Error('no photo was uploaded');
  return meta.pose;
};

describe("the model's picture of a walk photo", () => {
  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => 'blob:preview');
    URL.revokeObjectURL = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ status: 'ok', uptime: 1, commit: 'abc1234' })),
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    sessionStorage.clear();
  });

  it("renders the model from the photo's pose and field of view, after the photo is uploaded", async () => {
    const model = withModel();
    render(<Harness {...model} />);
    const shutter = screen.getByLabelText('Take photo');
    fireEvent.click(shutter);
    moveFigureAway();
    fireEvent.change(shutter, { target: { files: [new File(['x'], 'photo.jpg')] } });
    await screen.findByLabelText('Note');
    expect(model.renderModel).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Turn left' }));
    save();
    expect(await modelKept()).toHaveAttribute('role', 'status');

    const stored = photoPose(model);
    expect(stored.position.x).toBeCloseTo(start.x);
    expect(stored.yaw).toBeCloseTo(rad(5));
    const shot = model.renderModel.mock.calls[0]?.[0];
    expect(shot?.pose).toEqual(stored);
    expect(shot?.fovH).toBe(stored.fovH);
    expect(shot?.aspect).toBeCloseTo(4 / 3);
    expect(shot?.roll).toBe(0);
    expect(model.order).toEqual(['photo', 'render', 'model-render']);
    const [homeId, meta, image] = model.upload.mock.calls[0] ?? [];
    expect(homeId).toBe('mock-home');
    expect(await image?.text()).toBe('render');
    expect(meta).toMatchObject({
      kind: 'model-render',
      generator: 'my-home',
      sources: [{ kind: 'photo', id: 'photo-1', role: 'reference' }],
      params: { photoId: 'photo-1', pose: stored, commit: 'abc1234' },
    });
    expect(model.onKept).toHaveBeenCalledTimes(1);
  });

  it('keeps the photo when the render fails, shows the failure and tries again', async () => {
    const model = withModel();
    const onSaved = vi.fn();
    model.renderModel.mockRejectedValueOnce(new Error('context lost'));
    render(<Harness {...model} onSaved={onSaved} />);
    await takePhoto();
    save();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "The model's picture of the photo was not kept. The photo is saved.",
    );
    expect(screen.getByText('context lost')).not.toBeVisible();
    expect(screen.getByText('Photo saved')).toBeInTheDocument();
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(model.api.upload).toHaveBeenCalledTimes(1);
    expect(model.upload).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Update pose' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: "Try the model's picture again" }));
    await modelKept();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(model.upload).toHaveBeenCalledTimes(1);
    expect(model.api.upload).toHaveBeenCalledTimes(1);
  });

  it('keeps the photo when the upload of the render fails', async () => {
    const model = withModel();
    model.upload.mockRejectedValueOnce(new Error('413, too large'));
    render(<Harness {...model} />);
    await takePhoto();
    save();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /was not kept\. The photo is saved\./,
    );
    expect(screen.getByText('413, too large')).not.toBeVisible();
    expect(screen.getByText('Photo saved')).toBeInTheDocument();
    expect(model.onKept).not.toHaveBeenCalled();
  });

  it('says so in the bar when the render fails after the sheet is closed', async () => {
    const model = withModel();
    const pending: { fail?: (error: Error) => void } = {};
    model.renderModel.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          pending.fail = reject;
        }),
    );
    render(<Harness {...model} />);
    await takePhoto();
    save();
    expect(await screen.findByText(/Keeping the model's picture/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await waitFor(() => expect(pending.fail).toBeDefined());
    await act(async () => pending.fail?.(new Error('context lost')));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      "The model's picture of the photo was not kept. The photo is saved.",
    );
    expect(within(alert).getByText('context lost')).not.toBeVisible();
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(model.upload).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });

  it('puts the failure away on OK', async () => {
    const model = withModel();
    model.renderModel.mockRejectedValue(new Error('context lost'));
    render(<Harness {...model} />);
    await takePhoto();
    save();
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'OK' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(model.upload).not.toHaveBeenCalled();
  });

  it('renders again from an updated pose, in place of the first render', async () => {
    const model = withModel();
    render(<Harness {...model} />);
    await takePhoto();
    save();
    await modelKept();
    fireEvent.click(screen.getByRole('button', { name: 'Turn right' }));
    fireEvent.click(screen.getByRole('button', { name: 'Update pose' }));
    await waitFor(() => expect(model.upload).toHaveBeenCalledTimes(2));
    const updated = model.api.update.mock.calls[0]?.[1].pose;
    expect(updated?.yaw).toBeCloseTo(rad(-5));
    expect(model.renderModel.mock.calls[1]?.[0].pose).toEqual(updated);
    const second = model.upload.mock.calls[1]?.[1];
    expect(second?.params).toMatchObject({ photoId: 'photo-1', pose: updated });
    expect(second?.supersedesId).toBe('ai-00000000-0000-4000-8000-000000000001');
  });

  it('takes no model picture for a photo that is not uploaded', async () => {
    const model = withModel();
    model.api.upload.mockRejectedValueOnce(new Error('offline'));
    render(<Harness {...model} />);
    await takePhoto();
    save();
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(model.renderModel).not.toHaveBeenCalled();
    expect(model.upload).not.toHaveBeenCalled();
  });

  describe('with the camera inside the page', () => {
    const track = { stop: vi.fn(), kind: 'video' };
    const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
    beforeEach(() => {
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: { getUserMedia: vi.fn(async () => stream) },
      });
      vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    });
    afterEach(() => {
      Reflect.deleteProperty(navigator, 'mediaDevices');
      vi.restoreAllMocks();
    });

    it.each(['Camera app', 'Gallery'])(
      'renders the model from the pose kept at the tap on %s, not from where the figure is afterwards',
      async (source) => {
        const model = withModel();
        render(<Harness {...model} />);
        fireEvent.click(screen.getByRole('button', { name: 'Take photo' }));
        const camera = within(await screen.findByRole('region', { name: 'Camera' }));
        const input = camera.getByLabelText(source);
        fireEvent.click(input);
        moveFigureAway();
        fireEvent.change(input, {
          target: { files: [new File(['picked'], 'old.jpg', { type: 'image/jpeg' })] },
        });
        await screen.findByRole('region', { name: 'New photo' });
        save();
        await modelKept();
        const stored = photoPose(model);
        expect(stored.position.x).toBeCloseTo(start.x);
        expect(stored.yaw).toBeCloseTo(start.yaw);
        const shot = model.renderModel.mock.calls[0]?.[0];
        expect(shot?.pose).toEqual(stored);
        expect(shot?.fovH).toBe(stored.fovH);
        expect(model.upload.mock.calls[0]?.[1].params).toMatchObject({
          photoId: 'photo-1',
          pose: stored,
        });
      },
    );
  });
});
