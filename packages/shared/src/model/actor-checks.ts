import type { HomeActor, HomeAgent, HomeSpot } from './actors';

type Path = (string | number)[];

interface ActorModel {
  actors?: readonly HomeActor[] | undefined;
  spots?: readonly HomeSpot[] | undefined;
  agents?: readonly HomeAgent[] | undefined;
}

export function checkActors(
  model: ActorModel,
  levels: ReadonlySet<string>,
  issue: (path: Path, message: string) => void,
  claim: (id: string, path: Path) => void,
) {
  for (const kind of ['actors', 'spots', 'agents'] as const)
    model[kind]?.forEach((item, i) => claim(item.id, [kind, i, 'id']));
  const level = (path: Path, levelId: string) => {
    if (!levels.has(levelId)) issue(path, `Unknown level "${levelId}"`);
  };
  model.actors?.forEach(({ rest }, i) => level(['actors', i, 'rest', 'levelId'], rest.levelId));
  model.spots?.forEach((spot, i) => level(['spots', i, 'levelId'], spot.levelId));
}
