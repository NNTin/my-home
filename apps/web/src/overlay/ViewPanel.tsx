import { SurfaceHead } from '../hud/SurfaceHead';
import { SkButton } from '../hud/SkButton';
import { SkCheckbox } from '../hud/SkCheckbox';
import { SkToggle } from '../hud/SkToggle';
import { lazy, Suspense, useState, type ReactNode } from 'react';
import type { HomeScene } from '../builder/buildHome';
import { toggleId, type Visibility } from '../builder/visibility';
import type { Quality } from '../quality/setting';
import type { ViewLooks } from '../quality/viewLooks';
import { SkTabs } from '../hud/SkTabs';
import { SkFold } from '../hud/SkFold';
import { SkPanel } from '../hud/SkPanel';
import { Tipped } from '../info-tips/InfoTip';

interface Props {
  scene: HomeScene;
  visibility: Visibility;
  onChange(visibility: Visibility): void;
  onRoomNames(on: boolean): void;
  compassLetters: boolean;
  onCompassLetters(on: boolean): void;
  quality: Quality;
  onQuality(quality: Quality): void;
  looks: ViewLooks;
  views?: ReactNode;
  phone?: boolean;
  onClose?: (() => void) | undefined;
}

const GraphicsTab = lazy(async () => ({
  default: (await import('../graphics-panel/graphics-settings')).GraphicsTab,
}));

export const VIEW_TABS = [
  { value: 'view', label: 'View' },
  { value: 'rendering', label: 'Rendering' },
  { value: 'lighting', label: 'Lighting' },
  { value: 'environment', label: 'Environment' },
  { value: 'advanced', label: 'Advanced' },
] as const;
type ViewTab = (typeof VIEW_TABS)[number]['value'];

const tabAsked = (search: string): ViewTab =>
  VIEW_TABS.find((t) => t.value === new URLSearchParams(search).get('tab'))?.value ?? 'view';

let lastTab: ViewTab | undefined;

export function resetViewTabForTests(): void {
  lastTab = undefined;
}

interface Item {
  id: string;
  name: string;
  shown: boolean;
  toggle(): void;
}

interface Group {
  id: string;
  name: string;
  all: string;
  items: Item[];
  setAll(shown: boolean): void;
}

function ViewToggle({
  id,
  label,
  on,
  onChange,
}: {
  id: string;
  label: string;
  on: boolean;
  onChange(on: boolean): void;
}) {
  return (
    <Tipped id={id}>
      <SkToggle
        className="toggle"
        size="compact"
        label={label}
        checked={on}
        onChange={() => onChange(!on)}
      />
    </Tipped>
  );
}

function ShowHide({ groups }: { groups: Group[] }) {
  return (
    <fieldset className="show-hide">
      <legend>Show / hide</legend>
      {groups
        .filter((g) => g.items.length > 0)
        .map((g) => {
          const count = g.items.filter((i) => i.shown).length;
          return (
            <Tipped key={g.name} id={g.id} top>
              <SkFold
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
            </Tipped>
          );
        })}
    </fieldset>
  );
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
  looks,
  views,
  phone = true,
  onClose,
}: Props) {
  const [tab, setTab] = useState<ViewTab>(() => lastTab ?? tabAsked(window.location.search));
  const choose = (next: string) => {
    const found = VIEW_TABS.find((t) => t.value === next)?.value ?? 'view';
    lastTab = found;
    setTab(found);
  };
  const set = (patch: Partial<Visibility>) => onChange({ ...visibility, ...patch });
  const hidden = (all: { id: string }[], shown: boolean) => (shown ? [] : all.map((x) => x.id));

  const groups: Group[] = [
    {
      id: 'hiddenLevels',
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
      id: 'hiddenApartments',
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
      id: 'hiddenOutdoor',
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
      <div className="view-tabs">
        <SkTabs label="Views and graphics" tabs={VIEW_TABS} value={tab} onChange={choose} />
      </div>
      {tab !== 'view' ? (
        <div role="tabpanel" aria-label={VIEW_TABS.find((t) => t.value === tab)?.label}>
          <Suspense fallback={<p className="note">Loading…</p>}>
            <GraphicsTab tab={tab} phone={phone} quality={quality} onQuality={onQuality} />
          </Suspense>
        </div>
      ) : (
        <div role="tabpanel" aria-label="View">
          <ViewToggle
            id="roomNames"
            label="Room names"
            on={visibility.showRoomNames}
            onChange={onRoomNames}
          />
          <ViewToggle
            id="compassLetters"
            label="Compass letters"
            on={compassLetters}
            onChange={onCompassLetters}
          />
          <ViewToggle
            id="planColours"
            label="Plan colours"
            on={looks.planColours}
            onChange={looks.onPlanColours}
          />
          <ViewToggle
            id="ceilingLights"
            label="Ceiling lights"
            on={looks.ceilingLights}
            onChange={looks.onCeilingLights}
          />
          {views}
          <ShowHide groups={groups} />
        </div>
      )}
    </SkPanel>
  );
}
