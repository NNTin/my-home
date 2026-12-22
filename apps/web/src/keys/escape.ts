export type EscapeLayer =
  | 'clock'
  | 'walk-map'
  | 'walk-options'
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
  readonly walkOptionsOpen: boolean;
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
  if (s.walking && s.walkOptionsOpen) return 'walk-options';
  if (s.sheetOpen('level')) return 'level';
  if (s.mobile && (s.sheetOpen('tools') || s.sheetOpen('map'))) return 'phone-menu';
  if (s.addOpen) return 'add';
  if (!s.mobile && s.surfaceOpen) return 'surface';
  if (s.mobile && s.sheetExpanded) return 'sheet';
  if (s.rendering) return undefined;
  if (s.measuring) return 'measure';
  if (s.selected) return 'selection';
  if (s.walking) return 'walk';
  return undefined;
}
