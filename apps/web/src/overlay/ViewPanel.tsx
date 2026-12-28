import { SurfaceHead } from '../hud/SurfaceHead';
import { SkButton } from '../hud/SkButton';
import { SkCheckbox } from '../hud/SkCheckbox';
import { SkToggle } from '../hud/SkToggle';
import type { ReactNode } from 'react';
import type { HomeScene } from '../builder/buildHome';
import { toggleId, type Visibility } from '../builder/visibility';
import type { Quality } from '../quality/setting';
import { QualityControl } from './QualityControl';
import { SkFold } from '../hud/SkFold';
import { SkPanel } from '../hud/SkPanel';

interface Props {
  scene: HomeScene;
  visibility: Visibility;
  onChange(visibility: Visibility): void;
  onRoomNames(on: boolean): void;
  compassLetters: boolean;
  onCompassLetters(on: boolean): void;
  quality: Quality;
  onQuality(quality: Quality): void;
  planColours: boolean;
  onPlanColours(on: boolean): void;
  views?: ReactNode;
  phone?: boolean;
  onClose?: (() => void) | undefined;
}

interface Item {
  id: string;
  name: string;
  shown: boolean;
  toggle(): void;
}

interface Group {
  name: string;
  all: string;
  items: Item[];
  setAll(shown: boolean): void;
}

export function ViewPanel({
  scene,
  visibility,
  onChange,
  onRoomNames,
  compassLetters,
  onCompassLetters,
  quality,
  onQuality,
  planColours,
  onPlanColours,
  views,
  phone = true,
  onClose,
}: Props) {
  const set = (patch: Partial<Visibility>) => onChange({ ...visibility, ...patch });
  const hidden = (all: { id: string }[], shown: boolean) => (shown ? [] : all.map((x) => x.id));

  const groups: Group[] = [
    {
      name: 'Hide a level',
      all: 'All levels',
      items: [...scene.levels].reverse().map((l) => ({
        id: l.id,
        name: l.name,
        shown: !visibility.hiddenLevels.includes(l.id),
        toggle: () => set({ hiddenLevels: toggleId(visibility.hiddenLevels, l.id) }),
      })),
      setAll: (shown) => set({ hiddenLevels: hidden(scene.levels, shown) }),
    },
    {
      name: 'Apartments',
      all: 'All apartments',
      items: scene.apartments.map((a) => ({
        id: a.id,
        name: a.name,
        shown: !visibility.hiddenApartments.includes(a.id),
        toggle: () => set({ hiddenApartments: toggleId(visibility.hiddenApartments, a.id) }),
      })),
      setAll: (shown) => set({ hiddenApartments: hidden(scene.apartments, shown) }),
    },
    {
      name: 'Outdoor',
      all: 'All outdoor',
      items: [
        ...scene.outdoorAreas.map((a) => ({
          id: a.id,
          name: a.name,
          shown: !visibility.hiddenOutdoorAreas.includes(a.id),
          toggle: () => set({ hiddenOutdoorAreas: toggleId(visibility.hiddenOutdoorAreas, a.id) }),
        })),
        {
          id: 'terrain',
          name: 'Terrain',
          shown: visibility.showTerrain,
          toggle: () => set({ showTerrain: !visibility.showTerrain }),
        },
      ],
      setAll: (shown) =>
        set({ hiddenOutdoorAreas: hidden(scene.outdoorAreas, shown), showTerrain: shown }),
    },
  ];

  return (
    <SkPanel className="overlay panel view-panel" label="Views">
      <SurfaceHead title="Views" thing="Views" onClose={onClose} />
      <SkToggle
        className="toggle"
        size="compact"
        label="Room names"
        checked={visibility.showRoomNames}
        onChange={() => onRoomNames(!visibility.showRoomNames)}
      >
        Room names
      </SkToggle>
      <SkToggle
        className="toggle"
        size="compact"
        label="Compass letters"
        checked={compassLetters}
        onChange={() => onCompassLetters(!compassLetters)}
      >
        Compass letters
      </SkToggle>
      <SkToggle
        className="toggle"
        size="compact"
        label="Plan colours"
        checked={planColours}
        onChange={() => onPlanColours(!planColours)}
      >
        Plan colours
      </SkToggle>
      {views}
      <QualityControl quality={quality} onChange={onQuality} phone={phone} />
      <fieldset className="show-hide">
        <legend>Show / hide</legend>
        {groups
          .filter((g) => g.items.length > 0)
          .map((g) => {
            const count = g.items.filter((i) => i.shown).length;
            return (
              <SkFold
                key={g.name}
                className="toggle-group"
                size="compact"
                title={g.name}
                note={`${count} of ${g.items.length} shown`}
              >
                <div className="buttons" role="group" aria-label={g.all}>
                  <SkButton
                    size="compact"
                    variant="secondary"
                    onClick={() => g.setAll(true)}
                    disabled={count === g.items.length}
                  >
                    Show all
                  </SkButton>
                  <SkButton
                    size="compact"
                    variant="secondary"
                    onClick={() => g.setAll(false)}
                    disabled={count === 0}
                  >
                    Hide all
                  </SkButton>
                </div>
                {g.items.map((i) => (
                  <SkCheckbox
                    key={i.id}
                    className="toggle"
                    size="compact"
                    checked={i.shown}
                    onChange={i.toggle}
                  >
                    {i.name}
                  </SkCheckbox>
                ))}
              </SkFold>
            );
          })}
      </fieldset>
    </SkPanel>
  );
}
