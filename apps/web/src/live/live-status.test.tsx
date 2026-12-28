import { HomeSeed } from '@my-home/shared';
import { SERVICE_STATUS, type LiveStatus } from '@my-home/shared/live';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { render } from '@testing-library/react';
import { act } from 'react';
import { Color, InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import realSeedJson from '../../../../data/homes/home.seed.json';
import { applyLiveStatus, clearLiveStatus } from './status-store';
import {
  isTint,
  LiveStatusLights,
  LiveStatusList,
  serviceState,
  STATUS_COLOURS,
  statusLights,
} from './live-status';

const placements = HomeSeed.parse(realSeedJson).placements;
const UNIT = 'first-floor-server-rack-1/unit-2';
const at = '2026-12-28T10:00:00.000Z';
const shown = (state: LiveStatus['state'], statusId = UNIT): LiveStatus => ({
  statusId,
  state,
  observedAt: at,
});
const levels = [
  { id: 'souterrain', index: 0, elevation: -2.6 },
  { id: 'ground-floor', index: 1, elevation: 0 },
  { id: 'first-floor', index: 2, elevation: 2.75 },
];
const database = SERVICE_STATUS.find(({ service }) => service === 'database');
if (!database) throw new Error('no database in the mapping');

afterEach(() => {
  act(() => applyLiveStatus({ type: 'snapshot', entities: [] }));
});

describe('the status lights', () => {
  it('light only the status elements the feed has, at their placed position', () => {
    expect(statusLights([], placements)).toEqual([]);
    const [light, ...rest] = statusLights(
      [shown('ok'), shown('down', 'no-such-piece/unit-2')],
      placements,
    );
    expect(rest).toEqual([]);
    expect(light).toMatchObject({ id: UNIT, levelId: 'first-floor', kind: 'unit', state: 'ok' });
  });

  it('gives a service its worst state', () => {
    expect(serviceState(database, [])).toBeUndefined();
    expect(serviceState(database, [shown('degraded')])).toBe('degraded');
    expect(
      serviceState({ ...database, statusIds: [UNIT, 'b/unit-4'] }, [
        shown('ok'),
        shown('down', 'b/unit-4'),
      ]),
    ).toBe('down');
  });

  it('draws one steady instanced light a status, coloured by state, hidden with its level', async () => {
    act(() => applyLiveStatus({ type: 'snapshot', entities: [], status: [shown('ok')] }));
    const renderer = await ReactThreeTestRenderer.create(
      <LiveStatusLights placements={placements} levels={levels} />,
    );
    const mesh = () => renderer.scene.children[0]?.instance as InstancedMesh;
    expect(mesh()).toBeInstanceOf(InstancedMesh);
    expect(mesh().count).toBe(1);
    const colour = new Color();
    mesh().getColorAt(0, colour);
    expect(`#${colour.getHexString()}`).toBe(STATUS_COLOURS.ok);
    const matrix = new Matrix4();
    mesh().getMatrixAt(0, matrix);
    const [light] = statusLights([shown('ok')], placements);
    const position = new Vector3().setFromMatrixPosition(matrix);
    expect(position.y).toBeCloseTo(2.75 + (light?.y ?? 0));
    expect(position.x).toBeCloseTo(light?.x ?? 0);

    await ReactThreeTestRenderer.act(async () =>
      applyLiveStatus({ type: 'status', status: [shown('unknown')] }),
    );
    mesh().getColorAt(0, colour);
    expect(`#${colour.getHexString()}`).toBe(STATUS_COLOURS.unknown);

    await renderer.update(
      <LiveStatusLights
        placements={placements}
        levels={levels}
        visibility={{ maxLevelIndex: 1, hiddenLevels: [] }}
      />,
    );
    mesh().getMatrixAt(0, matrix);
    expect(new Vector3().setFromMatrixScale(matrix).length()).toBe(0);
    await renderer.unmount();
  });

  it('tints a screen over its face, coloured by state, beside the lights of the units', async () => {
    const OVERVIEW = 'first-floor-screen-wall-2/screen-1-1';
    const ENCLOSURE = 'first-floor-storage-array-1/enclosure-1';
    act(() =>
      applyLiveStatus({
        type: 'snapshot',
        entities: [],
        status: [shown('ok'), shown('down', ENCLOSURE), shown('down', OVERVIEW)],
      }),
    );
    const renderer = await ReactThreeTestRenderer.create(
      <LiveStatusLights placements={placements} levels={levels} />,
    );
    const [dots, tint] = renderer.scene.children.map(({ instance }) => instance as InstancedMesh);
    expect(dots?.count).toBe(2);
    expect(tint?.count).toBe(1);
    expect(tint?.material).toMatchObject({ transparent: true, depthWrite: false });
    const colour = new Color();
    tint?.getColorAt(0, colour);
    expect(`#${colour.getHexString()}`).toBe(STATUS_COLOURS.down);

    const screen = statusLights([shown('down', OVERVIEW)], placements)[0];
    if (!screen?.size) throw new Error('the overview screen has no face size');
    expect(isTint(screen)).toBe(true);
    const matrix = new Matrix4();
    tint?.getMatrixAt(0, matrix);
    const position = new Vector3();
    const turn = new Quaternion();
    const scale = new Vector3();
    matrix.decompose(position, turn, scale);
    expect(scale.x).toBeCloseTo(screen.size[0]);
    expect(scale.y).toBeCloseTo(screen.size[1]);
    expect(position.y).toBeCloseTo(2.75 + screen.y);
    const front = new Vector3(0, 0, 1).applyQuaternion(turn);
    expect(front.x).toBeCloseTo(Math.sin(screen.rotationY));
    expect(position.x - screen.x).toBeGreaterThan(0);
    await renderer.unmount();
  });

  it('draws nothing without status', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <LiveStatusLights placements={placements} levels={levels} />,
    );
    expect(renderer.scene.children).toHaveLength(0);
    await renderer.unmount();
  });
});

describe('the status in words', () => {
  it('says each service and its state, follows changes and is gone with the stream', () => {
    const { container } = render(<LiveStatusList />);
    expect(container.textContent).toBe('');
    act(() => applyLiveStatus({ type: 'snapshot', entities: [], status: [shown('ok')] }));
    expect(container.querySelector('[data-testid="live-status"]')?.textContent).toBe(
      'Database: ok',
    );
    act(() => applyLiveStatus({ type: 'status', status: [shown('down')] }));
    expect(container.querySelector('li')?.dataset['state']).toBe('down');
    act(() =>
      applyLiveStatus({
        type: 'status',
        status: [shown('down', 'first-floor-screen-wall-2/screen-1-1')],
      }),
    );
    expect(container.querySelector('[data-testid="live-status"]')?.textContent).toBe(
      'Database: downOverview: down',
    );
    act(() => clearLiveStatus());
    expect(container.textContent).toBe('');
  });
});
