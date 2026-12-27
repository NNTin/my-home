import type { HomeActor, HomeAgent, HomeSpot } from './actors';
import type { Polygon } from './dimensions';
import { pointInPolygon, type Vec2 } from './plan-maths';

type Path = (string | number)[];

interface ActorModel {
  rooms: readonly { levelId: string; outline: Polygon }[];
  actors?: readonly HomeActor[] | undefined;
  spots?: readonly HomeSpot[] | undefined;
  agents?: readonly HomeAgent[] | undefined;
}

const missing = (kind: string, id: string) => `Unknown ${kind} "${id}"`;

export function checkActors(
  model: ActorModel,
  levels: ReadonlySet<string>,
  issue: (path: Path, message: string) => void,
  claim: (id: string, path: Path) => void,
) {
  model.actors?.forEach((actor, i) => claim(actor.id, ['actors', i, 'id']));
  model.spots?.forEach((spot, i) => claim(spot.id, ['spots', i, 'id']));
  model.agents?.forEach((agent, i) => claim(agent.id, ['agents', i, 'id']));
  model.actors?.forEach((actor, i) => {
    if (!levels.has(actor.rest.levelId))
      issue(['actors', i, 'rest', 'levelId'], missing('level', actor.rest.levelId));
  });
  model.spots?.forEach((spot, i) => {
    if (!levels.has(spot.levelId)) {
      issue(['spots', i, 'levelId'], missing('level', spot.levelId));
      return;
    }
    const at: Vec2 = [spot.at.x.value, spot.at.z.value];
    const inside = model.rooms.some(
      (room) =>
        room.levelId === spot.levelId &&
        pointInPolygon(
          at,
          room.outline.map((p): Vec2 => [p.x.value, p.z.value]),
        ),
    );
    if (!inside) issue(['spots', i, 'at'], `Spot "${spot.id}" lies in no room of its level`);
  });
  const spots = new Set(model.spots?.map((spot) => spot.id));
  model.agents?.forEach((agent, i) => {
    if (!agent.spot.includes(':') && !spots.has(agent.spot))
      issue(['agents', i, 'spot'], missing('spot', agent.spot));
  });
}
