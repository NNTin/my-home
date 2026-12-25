export type WalkLayer = 'viewfinder' | 'calibrate' | 'requests' | 'options';

export type WalkTop = WalkLayer | 'task';

export type EscapeLayer =
  | 'clock'
  | 'walk-map'
  | 'walk-layer'
  | 'level'
  | 'phone-menu'
  | 'add'
  | 'surface'
  | 'sheet'
  | 'measure'
  | 'selection'
  | 'walk';

export interface EscapeState {
  readonly mobile: boolean;
  readonly walking: boolean;
  readonly rendering: boolean;
  readonly clockOpen: boolean;
  readonly walkMapOpen: boolean;
  readonly walkTop: WalkTop | undefined;
  readonly sheetOpen: (sheet: 'level' | 'tools' | 'map') => boolean;
  readonly addOpen: boolean;
  readonly surfaceOpen: boolean;
  readonly sheetExpanded: boolean;
  readonly measuring: boolean;
  readonly selected: boolean;
}

export function escapeLayer(s: EscapeState): EscapeLayer | undefined {
  if (s.clockOpen) return 'clock';
  if (s.walkMapOpen) return 'walk-map';
  if (s.walking && s.walkTop !== undefined && s.walkTop !== 'task') return 'walk-layer';
  if (s.sheetOpen('level')) return 'level';
  if (s.mobile && (s.sheetOpen('tools') || s.sheetOpen('map'))) return 'phone-menu';
  if (s.addOpen) return 'add';
  if (!s.mobile && s.surfaceOpen) return 'surface';
  if (s.mobile && s.sheetExpanded) return 'sheet';
  if (s.rendering) return undefined;
  if (s.measuring) return 'measure';
  if (s.selected) return 'selection';
  if (s.walking && s.walkTop !== 'task') return 'walk';
  return undefined;
}
