export type SavingWay = 'draft' | 'undo' | 'once' | 'never';

export const DRAFT_HELD = 'Draft: review to save';
export const ALL_SAVED = 'All changes saved';

export const SAVING_WAY: Record<SavingWay, string> = {
  draft: 'A change here stays a draft until reviewed',
  undo: 'Saved at once, and History can undo it',
  once: 'Saved at once, with no undo',
  never: 'Nothing here is saved',
};

export function SavingTag({ way, className }: { way: SavingWay; className?: string }) {
  return (
    <p className={className ? `saving-tag ${className}` : 'saving-tag'} data-saving={way}>
      {SAVING_WAY[way]}
    </p>
  );
}
