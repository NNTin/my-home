import {
  catalog,
  defaultParams,
  furnitureSize,
  interiorLevelId,
  modelUses,
  mountingOf,
  isPlacedKind,
  type CatalogType,
  type HomeModel,
  type Note,
  type ParamValues,
  type Placement,
  type Use,
  HomeId,
} from '@my-home/shared';
import { viewerScene, type ViewerScene } from '@my-home/shared/viewer';
import { found, gone, notFound, refused } from '../core/errors';
import { homeStore } from '../db/homes';
import { noteStore } from '../db/notes';
import { placementStore } from '../db/placements';
import type { Db } from '../db/types';
import { useStore } from '../db/uses';
import { snapshot } from '../write';
import { pageOf } from './paging';
import { degrees, metres, openingKind, planOf, type Plan } from './plan';
import { planDrawing, type PlanDrawing, type PlanWidth } from './plan-drawing';
import type {
  CatalogParameter,
  CatalogTypeAnswer,
  CatalogTypeDetail,
  CatalogTypeFilter,
  FurnitureAnswer,
  FurnitureFilter,
  HomeOverview,
  NoteAnswer,
  OpeningAnswer,
  OpeningFilter,
  Page,
  RoomDetail,
  RoomFilter,
  RoomSummary,
  SearchInput,
  SearchKind,
  SearchMatch,
  ShownHome,
} from './shapes';

export interface ReadOptions {
  retentionDays: number;
}

type HomeChoice = string | undefined;

export interface HomeReader {
  overview(homeId: HomeChoice): Promise<HomeOverview>;
  rooms(homeId: HomeChoice, filter: RoomFilter): Promise<Page<RoomSummary>>;
  room(homeId: HomeChoice, roomId: string): Promise<RoomDetail>;
  openings(homeId: HomeChoice, filter: OpeningFilter): Promise<Page<OpeningAnswer>>;
  furniture(homeId: HomeChoice, filter: FurnitureFilter): Promise<Page<FurnitureAnswer>>;
  catalogTypes(homeId: HomeChoice, filter: CatalogTypeFilter): Promise<Page<CatalogTypeAnswer>>;
  catalogType(homeId: HomeChoice, typeId: string): Promise<CatalogTypeDetail>;
  search(homeId: HomeChoice, input: SearchInput): Promise<Page<SearchMatch>>;
  viewerScene(homeId: HomeChoice): Promise<ViewerScene>;
  shownHome(homeId: HomeChoice, roomId: string | undefined): Promise<ShownHome>;
  planDrawing(
    homeId: HomeChoice,
    options: {
      roomId?: string | undefined;
      width?: PlanWidth | undefined;
      labels?: boolean | undefined;
    },
  ): Promise<PlanDrawing>;
}

interface Loaded {
  model: HomeModel;
  plan: Plan;
  uses: Use[];
  byUse: Map<string, Use>;
  placements: Placement[];
  notes: Note[];
}

const EXCERPT = 80;
const MATCH_EXCERPT = 160;

function excerpt(text: string, around: number, length: number): string {
  if (text.length <= length) return text;
  const from = Math.max(0, Math.min(around - Math.floor(length / 4), text.length - length));
  const cut = text.slice(from, from + length - (from > 0 ? 2 : 1));
  return `${from > 0 ? '…' : ''}${cut}${from + cut.length < text.length ? '…' : ''}`;
}

const tokensOf = (query: string) =>
  query
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token !== '');

type Field = { field: SearchMatch['matched']['field']; text: string };

function matchOf(tokens: string[], fields: Field[]): Field | undefined {
  const lower = fields.map((f) => f.text.toLowerCase());
  if (!tokens.every((token) => lower.some((text) => text.includes(token)))) return undefined;
  return fields.find((_, i) => tokens.some((token) => lower[i]!.includes(token)));
}

const toNote = (note: Note): NoteAnswer => ({
  id: note.id,
  subject: { kind: note.subject.kind, id: note.subject.id },
  body: note.body,
  updatedAt: note.updatedAt,
});

function sizeOf(values: ParamValues) {
  const size = furnitureSize(values);
  return { width: metres(size.width), depth: metres(size.depth), height: metres(size.height) };
}

function defaultSize(type: CatalogType) {
  const size = sizeOf(defaultParams(type));
  return size.width === 0 && size.depth === 0 && size.height === 0 ? null : size;
}

function parametersOf(type: CatalogType): CatalogParameter[] {
  const parameters: CatalogParameter[] = [];
  for (const [key, spec] of Object.entries(type.params)) {
    if (spec.tier !== 'basic') continue;
    parameters.push({
      key,
      label: spec.label,
      type: spec.type,
      default: spec.default,
      min: 'min' in spec ? spec.min : spec.type === 'fraction' ? 0 : null,
      max: 'max' in spec ? spec.max : spec.type === 'fraction' ? 1 : null,
      step: 'step' in spec ? spec.step : null,
      options: spec.type === 'choice' ? spec.options.map((o) => ({ ...o })) : null,
    });
  }
  return parameters;
}

export function homeReader(db: Db, options: ReadOptions): HomeReader {
  const homes = homeStore(db);
  const uses = useStore(db, options);
  const placed = placementStore(db, options);
  const notes = noteStore(db);
  const loaded = new Map<HomeId, Promise<Loaded>>();

  const read = async (id: HomeId): Promise<Loaded> => {
    const model = found(await homes.get(id), 'Home', id);
    const inModel = new Set(modelUses(model).map((u) => u.id));
    const current = (await uses.list(id, {})).filter((u) => u.source === 'db' || inModel.has(u.id));
    return {
      model,
      plan: planOf(model),
      uses: current,
      byUse: new Map(current.map((u) => [u.id, u])),
      placements: await placed.list(id, false),
      notes: await notes.ofHome(id),
    };
  };

  const load = async (homeId: HomeChoice): Promise<Loaded> => {
    const chosen = homeId ?? (await homes.list(1))[0]?.id;
    if (chosen === undefined) throw gone('This environment has no home');
    const parsed = HomeId.safeParse(chosen);
    if (!parsed.success) throw notFound('Home', chosen);
    const id = parsed.data;
    let home = loaded.get(id);
    if (!home) {
      home = read(id);
      loaded.set(id, home);
    }
    return home;
  };

  const typeRef = (typeId: string) => ({ id: typeId, name: catalog.get(typeId)?.name ?? typeId });

  const furnitureOf = (home: Loaded, p: Placement): FurnitureAnswer => {
    const use = home.byUse.get(p.id);
    return {
      id: p.id,
      name: p.name,
      type: typeRef(p.typeId),
      roomId: p.roomId,
      levelId: p.levelId,
      size: sizeOf(use?.effective ?? p.params),
      position: { x: metres(p.position.x), z: metres(p.position.z) },
      rotation: degrees(p.rotationY),
      mounting: p.mounting,
      elevation: metres(p.elevation),
      status: use?.status ?? 'ok',
      problems: use?.problems ?? [],
    };
  };

  const openingOf = (home: Loaded, o: HomeModel['openings'][number]): OpeningAnswer => {
    const use = home.byUse.get(o.id);
    const wall = home.plan.wallOf(o);
    return {
      id: o.id,
      name: o.name,
      kind: openingKind(o),
      openingType: o.type,
      type: typeRef(o.typeId),
      width: metres(o.width.value),
      height: metres(o.height.value),
      sill: metres(o.sill.value),
      wallId: o.wallId,
      levelId: wall?.levelId ?? '',
      roomIds: home.plan.roomsOfOpening(o),
      outside: wall?.kind === 'exterior',
      parameters: use?.effective ?? {},
      status: use?.status ?? 'ok',
      problems: use?.problems ?? [],
    };
  };

  const level = (home: Loaded, id: string) =>
    found(
      home.model.levels.find((l) => l.id === id),
      'Level',
      id,
    );
  const room = (home: Loaded, id: string) =>
    found(
      home.model.rooms.find((r) => r.id === id),
      'Room',
      id,
    );

  const typeField = (typeId: string): Field => ({
    field: 'type',
    text: `${typeRef(typeId).name} (${typeId})`,
  });

  const roomOfUse = (home: Loaded, useId: string): string | null =>
    home.byUse.get(useId)?.roomIds[0] ?? null;

  return {
    async overview(homeId) {
      const home = await load(homeId);
      const { model, plan } = home;
      return {
        id: model.id,
        name: model.name,
        description: model.description ?? null,
        levels: model.levels.map((l) => {
          const rooms = model.rooms.filter((r) => r.levelId === l.id);
          return {
            id: l.id,
            name: l.name,
            elevation: metres(l.elevation.value),
            height: metres(l.height.value),
            floorArea: plan.floorArea(rooms),
            rooms: rooms.length,
          };
        }),
        apartments: model.apartments.map((a) => {
          const rooms = model.rooms.filter((r) => r.apartmentId === a.id);
          return {
            id: a.id,
            name: a.name,
            digital: a.kind === 'digital',
            levelIds: [...a.levelIds],
            floorArea: plan.floorArea(rooms),
            rooms: rooms.length,
          };
        }),
        counts: {
          rooms: model.rooms.length,
          openings: model.openings.length,
          furniture: home.placements.length,
        },
      };
    },

    async rooms(homeId, filter) {
      const home = await load(homeId);
      if (filter.levelId !== undefined) level(home, filter.levelId);
      if (filter.apartmentId !== undefined) {
        found(
          home.model.apartments.find((a) => a.id === filter.apartmentId),
          'Apartment',
          filter.apartmentId,
        );
      }
      const page = pageOf(
        home.model.rooms.filter(
          (r) =>
            (filter.levelId === undefined || r.levelId === filter.levelId) &&
            (filter.apartmentId === undefined || r.apartmentId === filter.apartmentId),
        ),
        filter,
      );
      return { ...page, items: page.items.map((r) => home.plan.roomSummary(r)) };
    },

    async room(homeId, roomId) {
      const home = await load(homeId);
      const r = room(home, roomId);
      const openings = home.plan.openingsOf(r);
      const furniture = home.placements.filter((p) => p.roomId === r.id);
      const subjects = new Set<string>([
        ...openings.map((o) => o.opening.id),
        ...furniture.map((p) => p.id),
      ]);
      return {
        ...home.plan.roomSummary(r),
        walls: home.plan.wallsOf(r).map((w) => ({
          id: w.wall.id,
          kind: w.wall.kind,
          length: metres(w.length),
          fullLength: metres(w.fullLength),
          thickness: metres(w.wall.thickness.value),
          otherSide: w.otherSide,
        })),
        openings: openings.map(({ opening: o, otherSide }) => ({
          id: o.id,
          name: o.name,
          kind: openingKind(o),
          openingType: o.type,
          width: metres(o.width.value),
          height: metres(o.height.value),
          sill: metres(o.sill.value),
          wallId: o.wallId,
          otherSide,
        })),
        furniture: furniture.map((p) => {
          const { width, depth } = furnitureOf(home, p).size;
          return { id: p.id, name: p.name, type: typeRef(p.typeId), footprint: { width, depth } };
        }),
        notes: home.notes
          .filter((n) => n.subject.kind === 'use' && subjects.has(n.subject.id))
          .map(toNote),
      };
    },

    async openings(homeId, filter) {
      const home = await load(homeId);
      if (filter.roomId !== undefined) room(home, filter.roomId);
      if (filter.levelId !== undefined) level(home, filter.levelId);
      const page = pageOf(
        home.model.openings.filter(
          (o) =>
            (filter.kind === undefined || openingKind(o) === filter.kind) &&
            (filter.levelId === undefined || home.plan.wallOf(o)?.levelId === filter.levelId) &&
            (filter.roomId === undefined || home.plan.roomsOfOpening(o).includes(filter.roomId)),
        ),
        filter,
      );
      return { ...page, items: page.items.map((o) => openingOf(home, o)) };
    },

    async furniture(homeId, filter) {
      const home = await load(homeId);
      if (filter.roomId !== undefined) room(home, filter.roomId);
      if (filter.levelId !== undefined) level(home, filter.levelId);
      const tokens = tokensOf(filter.query ?? '');
      const page = pageOf(
        home.placements.filter(
          (p) =>
            (filter.roomId === undefined || p.roomId === filter.roomId) &&
            (filter.levelId === undefined || p.levelId === filter.levelId) &&
            (filter.typeId === undefined || p.typeId === filter.typeId) &&
            (tokens.length === 0 ||
              matchOf(tokens, [
                { field: 'name', text: p.name },
                { field: 'id', text: p.id },
                typeField(p.typeId),
              ]) !== undefined),
        ),
        filter,
      );
      return { ...page, items: page.items.map((p) => furnitureOf(home, p)) };
    },

    async catalogTypes(homeId, filter) {
      const home = await load(homeId);
      const counts = new Map<string, number>();
      for (const use of home.uses) counts.set(use.typeId, (counts.get(use.typeId) ?? 0) + 1);
      const tokens = tokensOf(filter.query ?? '');
      const page = pageOf(
        catalog.types.filter(
          (t) =>
            (filter.kind === undefined || t.kind === filter.kind) &&
            (tokens.length === 0 ||
              matchOf(tokens, [
                { field: 'name', text: t.name },
                { field: 'id', text: t.id },
              ]) !== undefined),
        ),
        filter,
      );
      return {
        ...page,
        items: page.items.map((t) => ({
          id: t.id,
          kind: t.kind,
          name: t.name,
          defaultSize: defaultSize(t),
          uses: counts.get(t.id) ?? 0,
        })),
      };
    },

    async catalogType(homeId, typeId) {
      const home = await load(homeId);
      const type = found(catalog.get(typeId), 'Catalogue type', typeId);
      return {
        id: type.id,
        kind: type.kind,
        name: type.name,
        description: type.description,
        mounting: isPlacedKind(type) ? mountingOf(type) : null,
        defaultSize: defaultSize(type),
        parameters: parametersOf(type),
        uses: home.uses
          .filter((u) => u.typeId === type.id)
          .map((u) => ({ id: u.id, name: u.name, roomIds: [...u.roomIds] })),
        notes: home.notes
          .filter((n) => n.subject.kind === 'type' && n.subject.id === type.id)
          .map(toNote),
      };
    },

    async search(homeId, input) {
      const home = await load(homeId);
      const tokens = tokensOf(input.query);
      const wanted = (kind: SearchKind) => input.kinds === undefined || input.kinds.includes(kind);
      const matches: SearchMatch[] = [];
      const add = (
        kind: SearchKind,
        entry: { id: string; name: string; roomId: string | null },
        fields: Field[],
      ) => {
        const matched = matchOf(tokens, fields);
        if (matched) matches.push({ kind, ...entry, matched });
      };
      const named = (name: string, id: string): Field[] => [
        { field: 'name', text: name },
        { field: 'id', text: id },
      ];
      if (wanted('room')) {
        for (const r of home.model.rooms) {
          add('room', { id: r.id, name: r.name, roomId: r.id }, named(r.name, r.id));
        }
      }
      if (wanted('opening')) {
        for (const o of home.model.openings) {
          add(
            'opening',
            { id: o.id, name: o.name, roomId: home.plan.roomsOfOpening(o)[0] ?? null },
            [...named(o.name, o.id), typeField(o.typeId)],
          );
        }
      }
      if (wanted('furniture')) {
        for (const p of home.placements) {
          add('furniture', { id: p.id, name: p.name, roomId: p.roomId }, [
            ...named(p.name, p.id),
            typeField(p.typeId),
          ]);
        }
      }
      if (wanted('catalog-type')) {
        for (const t of catalog.types) {
          add('catalog-type', { id: t.id, name: t.name, roomId: null }, named(t.name, t.id));
        }
      }
      if (wanted('note')) {
        for (const n of home.notes) {
          if (n.subject.kind === 'use' && !home.byUse.has(n.subject.id)) continue;
          const matched = matchOf(tokens, [{ field: 'body', text: n.body }]);
          if (!matched) continue;
          matches.push({
            kind: 'note',
            id: n.id,
            name: excerpt(n.body, 0, EXCERPT),
            roomId: n.subject.kind === 'use' ? roomOfUse(home, n.subject.id) : null,
            matched: {
              field: 'body',
              text: excerpt(n.body, n.body.toLowerCase().indexOf(tokens[0]!), MATCH_EXCERPT),
            },
          });
        }
      }
      return pageOf(matches, input);
    },

    async shownHome(homeId, roomId) {
      const { model, plan } = await load(homeId);
      const level = model.levels.find((l) => l.id === interiorLevelId(model))!;
      const apartment = model.apartments.find((a) => a.levelIds.includes(level.id));
      const room =
        roomId === undefined
          ? undefined
          : found(
              model.rooms.find((r) => r.id === roomId),
              'Room',
              roomId,
            );
      if (room && room.levelId !== level.id) {
        throw refused(
          'invalid',
          `Room "${room.id}" is not modelled inside: the viewer shows the ${level.name} only`,
        );
      }
      const shown = room?.name ?? apartment?.name ?? level.name;
      return {
        home: { id: model.id, name: model.name },
        level: { id: level.id, name: level.name },
        apartment: apartment ? { id: apartment.id, name: apartment.name } : null,
        focus: room ? { id: room.id, name: room.name } : null,
        rooms: model.rooms
          .filter((r) => r.levelId === level.id)
          .map((r) => ({ id: r.id, name: r.name, floorArea: plan.floorArea([r]) })),
        message: `The viewer shows the ${shown}.`,
      };
    },

    async planDrawing(homeId, options) {
      return planDrawing(await this.viewerScene(homeId), options);
    },

    async viewerScene(homeId) {
      const home = await load(homeId);
      return viewerScene({
        model: home.model,
        placements: home.placements,
        openingParams: new Map(
          home.uses
            .filter((u) => Object.keys(u.overrides).length > 0)
            .map((u) => [u.id, u.effective]),
        ),
      });
    },
  };
}

export const readHome = <R>(
  db: Db,
  options: ReadOptions,
  run: (reader: HomeReader) => Promise<R>,
): Promise<R> => snapshot(db, (tx) => run(homeReader(tx as Db, options)));
