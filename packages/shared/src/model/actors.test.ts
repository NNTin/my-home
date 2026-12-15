import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ACTOR_STATES, HomeActor, MODEL_IDS, REST_STATES } from './actors';
import { HomeModel, LevelId } from './home-model';
import { formatIssues } from './issues';

const readJson = (path: string): unknown =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const mockHome = () => structuredClone(readJson('../../test-fixtures/mock-home.json')) as HomeModel;
const issuesOf = (home: unknown) => {
  const result = HomeModel.safeParse(home);
  return result.success ? [] : formatIssues(result.error);
};

const at = (x: number, z: number) => ({
  x: { value: x, source: 'mock' as const },
  z: { value: z, source: 'mock' as const },
});

const chili = (levelId: string): HomeActor => ({
  id: 'chili',
  name: 'Chili',
  model: 'cat.chili',
  rest: {
    levelId: LevelId.parse(levelId),
    at: at(1, 2),
    yaw: { value: 90, source: 'mock' },
    state: 'sit',
  },
});

describe('the actors of a home', () => {
  it('are optional, and accepted on a level of the home', () => {
    const home = mockHome();
    expect(issuesOf(home)).toEqual([]);
    home.actors = [chili(home.levels[0]?.id ?? '')];
    expect(issuesOf(home)).toEqual([]);
  });

  it('rest on a level the home has, and have ids no other thing of the home has', () => {
    const home = mockHome();
    const level = home.levels[0]?.id ?? '';
    home.actors = [chili('no-such-level'), chili(level), { ...chili(level), id: home.id }];
    expect(issuesOf(home)).toEqual([
      { path: 'actors[1].id', message: 'Duplicate id "chili" (already used by actors[0])' },
      { path: 'actors[2].id', message: `Duplicate id "${home.id}" (already used by the home)` },
      { path: 'actors[0].rest.levelId', message: 'Unknown level "no-such-level"' },
    ]);
  });

  it('name a model that exists, a resting state that is still, and nothing more', () => {
    const { success: unknownModel } = HomeActor.safeParse({ ...chili('a'), model: 'cat.nobody' });
    const walking = { ...chili('a'), rest: { ...chili('a').rest, state: 'walk' } };
    expect(unknownModel).toBe(false);
    expect(HomeActor.safeParse(walking).success).toBe(false);
    expect(HomeActor.safeParse({ ...chili('a'), speed: 2 }).success).toBe(false);
    expect(HomeActor.safeParse({ ...chili('a'), stretch: at(2, 3) }).success).toBe(false);
  });

  it('rest in a state every model can be asked for', () => {
    for (const state of REST_STATES) expect(ACTOR_STATES).toContain(state);
    expect(MODEL_IDS).toContain('cat.chili');
  });
});
