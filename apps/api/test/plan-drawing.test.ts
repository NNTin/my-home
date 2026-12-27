import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { catalog, effectiveParams, footprintsOf, HomeModel, HomeSeed } from '@my-home/shared';
import { viewerScene } from '@my-home/shared/viewer';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { HttpProblem } from '../src/core/errors';
import { createLimits } from '../src/mcp/limits';
import { homesFolder } from '../src/paths';
import { rasterize } from '../src/photos/draw';
import { planDrawing, planSvg, PLAN_WIDTHS } from '../src/read/plan-drawing';

const read = async (name: string) =>
  JSON.parse(await readFile(join(homesFolder, name), 'utf8')) as unknown;
const model = HomeModel.parse(await read('home.json'));
const seed = HomeSeed.parse(await read('home.seed.json'));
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
const KITCHEN = 'souterrain-kitchen';

describe('the drawn plan of the level modelled inside', () => {
  const whole = planDrawing(scene);

  it('holds the rooms, walls, windows, doors, the stair and the furniture as shapes (the golden file)', async () => {
    await expect(`${JSON.stringify(whole, null, 1)}\n`).toMatchFileSnapshot(
      './__golden__/plan-drawing.json',
    );
    const count = (kind: string) => whole.shapes.filter((s) => s.kind === kind).length;
    expect(count('room')).toBe(8);
    expect(count('window') + count('door')).toBe(scene.home.openings.length);
    expect(count('wall')).toBeGreaterThan(scene.home.walls.length);
    expect(count('stair')).toBeGreaterThan(0);
    const pieces = (typeId: string, params: Record<string, string | number>) => {
      const type = catalog.get(typeId)!;
      return footprintsOf(type, effectiveParams(type, params).values).length;
    };
    expect(count('furniture')).toBe(
      scene.placements
        .filter((p) => p.mounting !== 'ceiling')
        .reduce((sum, p) => sum + pieces(p.typeId, p.params), 0),
    );
    expect(count('furniture')).toBeGreaterThan(
      scene.placements.filter((p) => p.mounting !== 'ceiling').length,
    );
  });

  it('covers the building with a margin, at the asked size, and says so', () => {
    expect(whole.level).toEqual({ id: 'souterrain', name: 'Souterrain' });
    expect(whole.room).toBeNull();
    expect(Math.max(whole.width, whole.height)).toBe(1024);
    const { minX, minZ, maxX, maxZ } = whole.rectangle;
    for (const p of scene.home.building.footprint) {
      expect(p.x).toBeGreaterThan(minX);
      expect(p.x).toBeLessThan(maxX);
      expect(p.z).toBeGreaterThan(minZ);
      expect(p.z).toBeLessThan(maxZ);
    }
    expect((maxX - minX) / whole.metresPerPixel).toBeCloseTo(whole.width, 0);
    expect((maxZ - minZ) / whole.metresPerPixel).toBeCloseTo(whole.height, 0);
    for (const width of PLAN_WIDTHS) {
      const sized = planDrawing(scene, { width });
      expect(Math.max(sized.width, sized.height)).toBe(width);
      expect(sized.rectangle.minX).toBe(whole.rectangle.minX);
      expect(sized.rectangle.maxX).toBeCloseTo(whole.rectangle.maxX, 1);
    }
  });

  it("covers one room's rectangle when a room is asked for, and refuses a room that is not there", () => {
    const kitchen = planDrawing(scene, { roomId: KITCHEN, width: 768 });
    expect(kitchen.room).toEqual({ id: KITCHEN, name: 'Kitchen' });
    const outline = scene.home.rooms.find((r) => r.id === KITCHEN)!.outline;
    const xs = outline.map((p) => p.x);
    const zs = outline.map((p) => p.z);
    expect(kitchen.rectangle.minX).toBeCloseTo(Math.min(...xs) - 0.6, 3);
    expect(kitchen.rectangle.maxX).toBeCloseTo(Math.max(...xs) + 0.6, 1);
    expect(kitchen.rectangle.minZ).toBeCloseTo(Math.min(...zs) - 0.6, 3);
    expect(kitchen.metresPerPixel).toBeLessThan(whole.metresPerPixel);
    expect(Math.max(kitchen.width, kitchen.height)).toBe(768);
    expect(() => planDrawing(scene, { roomId: 'ground-floor-reception' })).toThrow(HttpProblem);
    expect(() => planDrawing(scene, { roomId: 'no-such-room' })).toThrow('not found');
  });

  it('writes the room names, the areas and the scale, and nothing that says where the house is', () => {
    const svg = planSvg(whole);
    expect(svg).toContain('>Kitchen</text>');
    expect(svg).toContain('>11.22 m²</text>');
    expect(svg).toMatch(/>\d(\.\d)? m<\/text>/);
    const texts = [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]!);
    const allowed = new Set([...scene.home.rooms.map((r) => r.name), `${whole.scaleBar.metres} m`]);
    expect(texts.filter((t) => !allowed.has(t) && !/^\d+\.\d\d m²$/.test(t))).toEqual([]);
    expect(svg).not.toMatch(/north|compass|°|href|<image|https?:\/\/(?!www\.w3\.org)/i);
    const plain = planSvg(planDrawing(scene, { labels: false }));
    expect([...plain.matchAll(/<text/g)]).toHaveLength(1);
  });

  it('escapes a name, so a room called like markup is text', () => {
    const named = structuredClone(scene);
    named.home.rooms[0]!.name = 'A <b>&</b> room';
    expect(planSvg(planDrawing(named))).toContain('>A &lt;b&gt;&amp;&lt;/b&gt; room</text>');
  });

  it('is drawn to a PNG of the stated size, the same bytes each time, and nothing but pixels', async () => {
    const svg = planSvg(whole);
    const [one, two] = [await rasterize(svg), await rasterize(svg)];
    expect(one.data.equals(two.data)).toBe(true);
    expect([one.width, one.height]).toEqual([whole.width, whole.height]);
    expect(one.data.length).toBeLessThan(300_000);
    const { format, width, height, exif, icc, xmp } = await sharp(one.data).metadata();
    expect([format, width, height]).toEqual(['png', whole.width, whole.height]);
    expect([exif, icc, xmp]).toEqual([undefined, undefined, undefined]);
    const chunks = [...one.data.toString('latin1').matchAll(/(tEXt|iTXt|zTXt|tIME|eXIf)/g)];
    expect(chunks).toEqual([]);
    const { channels } = await sharp(one.data).stats();
    expect(Math.max(...channels.map((c) => c.max - c.min))).toBeGreaterThan(100);
  });
});

describe('the limits per grant', () => {
  it('lets through what the minute allows, says how long to wait, and counts each grant alone', () => {
    let now = new Date('2026-12-01T10:00:00.000Z');
    const limits = createLimits(() => now);
    const limit = { group: 'render', perMinute: 6, perHour: 8 };
    for (let call = 0; call < 6; call++) expect(limits.take('grant-a', limit)).toBe(0);
    expect(limits.take('grant-a', limit)).toBe(60);
    expect(limits.take('grant-b', limit)).toBe(0);
    expect(limits.take('grant-a', { group: 'drawing', perMinute: 30 })).toBe(0);
    now = new Date(now.getTime() + 20_000);
    expect(limits.take('grant-a', limit)).toBe(40);
    now = new Date(now.getTime() + 40_000);
    expect(limits.take('grant-a', limit)).toBe(0);
    expect(limits.take('grant-a', limit)).toBe(0);
    expect(limits.take('grant-a', limit)).toBe(3540);
    now = new Date(now.getTime() + 3_540_000);
    expect(limits.take('grant-a', limit)).toBe(0);
  });
});
