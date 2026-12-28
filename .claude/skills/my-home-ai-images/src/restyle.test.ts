import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EXIT } from '../../my-home-environments/src/exit';
import { FIRST, leftovers, logs, OTHER, PHOTO, read, scene, SECOND } from './test/scene';

describe('ai-image.sh restyle', () => {
  it('restyle shoots the model at a fixed minute, sends the render alone and names it as the base', async () => {
    const s = scene();
    const { code, out } = await s.run(
      'staging',
      'restyle',
      PHOTO,
      '--minute',
      '600',
      '--look',
      'warm lamp light',
    );
    expect([code, out]).toEqual([EXIT.ok, SECOND]);
    expect(s.renders[0]?.slice(3)).toEqual([
      '--home',
      'home',
      '--viewport',
      '1080x1440',
      '--minute',
      '600',
      PHOTO,
    ]);
    const render = s.stored.get(FIRST)?.meta as { kind: string; params: Record<string, unknown> };
    expect([render.kind, render.params.photoId, render.params.sunMinute]).toEqual([
      'model-render',
      PHOTO,
      600,
    ]);
    const restyled = s.stored.get(SECOND)?.meta as {
      kind: string;
      template: string;
      sources: unknown;
      params: unknown;
    };
    expect([restyled.kind, restyled.template]).toEqual(['restyle', 'restyle@1']);
    expect(restyled.sources).toEqual([
      { kind: 'generated', id: FIRST, role: 'base' },
      { kind: 'photo', id: PHOTO, role: 'reference' },
    ]);
    expect(restyled.params).toEqual({
      look: 'warm lamp light',
      photoId: PHOTO,
      sunMinute: 600,
      structure: 0.82,
    });
    const sent = read(logs.stdin);
    expect(sent).toContain('/src/render.jpg"]');
    expect(sent).not.toContain(`${PHOTO}.jpg`);
    expect(read(logs.convert)).not.toContain(`${PHOTO}.webp`);
    expect(sent).toContain('Show above all: warm lamp light.');
    expect(sent).not.toContain('{{');
    expect(s.attempts).toEqual([{ skill: 'restyle', outcome: 'ok', generatedImageId: SECOND }]);
    expect(leftovers()).toEqual([]);
  });

  it('restyle of a stored render shoots nothing, keeps its minute, and refuses what is no render', async () => {
    const THIRD = 'ai-00000000-0000-0000-0000-000000000003';
    const s = scene();
    await s.run('staging', 'restyle', PHOTO);
    expect((s.stored.get(FIRST)?.meta.params as { sunMinute: number }).sunMinute).toBe(720);
    writeFileSync(logs.stdin, '');
    const again = await s.run('staging', 'restyle', FIRST, '--look', 'soft contact shadows');
    expect([again.code, again.out]).toEqual([EXIT.ok, THIRD]);
    expect(s.renders.length).toBe(1);
    expect(read(logs.stdin)).toContain(`/src/${FIRST}.jpg"]`);
    const restyled = s.stored.get(THIRD)?.meta as { sources: unknown; params: unknown };
    expect(restyled.sources).toEqual([
      { kind: 'generated', id: FIRST, role: 'base' },
      { kind: 'photo', id: PHOTO, role: 'reference' },
    ]);
    expect(restyled.params).toEqual({
      look: 'soft contact shadows',
      photoId: PHOTO,
      sunMinute: 720,
      structure: 0.82,
    });
    writeFileSync(logs.codex, '');
    const refusals: [string[], number, string][] = [
      [['restyle', SECOND], EXIT.error, 'restyle draws a model render again'],
      [['restyle', FIRST, '--minute', '600'], EXIT.usage, 'keeps the minute'],
      [['restyle', PHOTO, '--minute', '1440'], EXIT.usage, '0 to 1439'],
      [['restyle', PHOTO, OTHER], EXIT.usage, 'restyle takes one photo'],
      [['restyle', PHOTO, '--no-render'], EXIT.usage, 'for geometry only'],
      [['cleanup', PHOTO, '--look', 'x'], EXIT.usage, 'for restyle only'],
      [['restyle', PHOTO, '--look', 'the street outside'], EXIT.refused, 'location'],
    ];
    for (const [args, exit, message] of refusals) {
      const { code, err } = await s.run('staging', ...args);
      expect([code, err]).toEqual([exit, expect.stringContaining(message)]);
    }
    expect(read(logs.codex)).not.toContain('exec');
  });

  it('a restyle whose room moved exits 4 and uploads nothing but the render', async () => {
    const s = scene({ structure: 'moved' });
    const { code } = await s.run('staging', 'restyle', PHOTO);
    expect(code).toBe(EXIT.broken);
    expect([...s.stored.values()].map((entry) => entry.meta.kind)).toEqual([]);
    expect(s.attempts).toEqual([{ skill: 'restyle', outcome: 'rejected-by-check' }]);
  });
});
