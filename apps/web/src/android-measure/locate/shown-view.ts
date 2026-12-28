import type { ShownLine } from '@my-home/shared/locate';

export type ShownView = ShownLine['view'];

export function shownViews(record: (line: Omit<ShownLine, 't'>) => void) {
  let current: ShownView | null = null;
  let frames = 0;
  return (view: ShownView) => {
    if (view === current) {
      frames++;
      return;
    }
    record({ kind: 'shown', view, after: frames });
    current = view;
    frames = 1;
  };
}
