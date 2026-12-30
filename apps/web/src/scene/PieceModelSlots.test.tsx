import ReactThreeTestRenderer from '@react-three/test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ModelsOutcome } from '../models/model-layer';
import { modelledPieces } from './modelledPieces';
import { modelsSource } from './modelsState';
import { PieceModelsHeld, type ModelledItem } from './PieceModelSlots';

const layer = vi.hoisted(() => ({
  imported: false,
  settle: (_outcome: ModelsOutcome) => {},
  drawn: (_ids: ReadonlySet<string>) => {},
  items: [] as readonly { id: string }[],
}));

vi.mock('../models/model-layer', () => {
  layer.imported = true;
  return {
    PieceModels: ({
      items,
      onSettled,
      onDrawn,
    }: {
      items: readonly { id: string }[];
      onSettled(outcome: ModelsOutcome): void;
      onDrawn(ids: ReadonlySet<string>): void;
    }) => {
      layer.items = items;
      layer.settle = onSettled;
      layer.drawn = onDrawn;
      return null;
    },
  };
});

const attribute = () => document.documentElement.getAttribute('data-app-models');
const desk: ModelledItem = { id: 'desk', position: [0, 0, 0], rotationY: 0 };
const camera: ModelledItem = {
  id: 'camera',
  model: 'electric.emeet-pixy',
  position: [1, 0.75, 2],
  rotationY: 0,
};

function frameSource() {
  const moving = new Set<string>();
  return {
    moving,
    materialsChanged: vi.fn(),
    setMoving: (source: string, on: boolean) =>
      void (on ? moving.add(source) : moving.delete(source)),
  };
}

afterEach(() => {
  layer.items = [];
});

describe("the scene's slot for placed models", () => {
  it('never asks for the chunk when no placed piece names a model', async () => {
    const frame = frameSource();
    const renderer = await ReactThreeTestRenderer.create(
      <PieceModelsHeld items={[desk]} frame={frame} />,
    );
    expect(attribute()).toBeNull();
    expect(frame.moving.size).toBe(0);
    expect(layer.imported).toBe(false);
    await renderer.unmount();
  });

  it('holds the view from the start, and publishes the pieces whose model is drawn', async () => {
    const frame = frameSource();
    const renderer = await ReactThreeTestRenderer.create(
      <PieceModelsHeld items={[desk, camera]} frame={frame} />,
    );
    expect(attribute()).toBe('loading');
    expect(frame.moving.has('piece-models')).toBe(true);
    await ReactThreeTestRenderer.act(async () => void (await Promise.resolve()));
    expect(layer.items.map(({ id }) => id)).toEqual(['camera']);

    const scene = renderer.scene.instance;
    await ReactThreeTestRenderer.act(async () => {
      layer.drawn(new Set(['camera']));
      layer.settle('ready');
    });
    expect(attribute()).toBe('ready');
    expect(frame.moving.size).toBe(0);
    expect([...modelledPieces.of(scene)]).toEqual(['camera']);

    await renderer.unmount();
    expect(attribute()).toBeNull();
    expect(modelledPieces.of(scene).size).toBe(0);
  });

  it('says loading while the cats load, even when the placed models are ready', async () => {
    const cats = modelsSource();
    cats.set('loading');
    const renderer = await ReactThreeTestRenderer.create(<PieceModelsHeld items={[camera]} />);
    await ReactThreeTestRenderer.act(async () => void (await Promise.resolve()));
    await ReactThreeTestRenderer.act(async () => layer.settle('ready'));
    expect(attribute()).toBe('loading');
    cats.set('ready');
    expect(attribute()).toBe('ready');
    cats.clear();
    await ReactThreeTestRenderer.act(async () => layer.settle('failed'));
    expect(attribute()).toBe('failed');
    await renderer.unmount();
    expect(attribute()).toBeNull();
  });
});
