import { SkClose } from '../hud/SkClose';
import { SkButton } from '../hud/SkButton';
import { SkIconButton } from '../hud/SkIconButton';
import type { CurtainOf } from '../curtains/curtainState';
import { CurtainSlider } from './CurtainSlider';

export const RAISE_STEP = 5;

export interface FurnitureToolbarProps {
  name: string;
  href: string;
  onRotate(steps: number): void;
  onRaise?(cm: number): void;
  onDuplicate(): void;
  onDelete(): void;
  onMore(): void;
}

export function FurnitureToolbar({
  name,
  href,
  onRotate,
  onRaise,
  onDuplicate,
  onDelete,
  onMore,
}: FurnitureToolbarProps) {
  return (
    <div className="item-toolbar" role="toolbar" aria-label={`${name}: edit`}>
      <span className="item-toolbar-name">{name}</span>
      <SkIconButton
        size="compact"
        icon="rotate-left"
        dir="ccw"
        label="Rotate left"
        onClick={() => onRotate(1)}
      />
      <SkIconButton
        size="compact"
        icon="rotate-right"
        dir="cw"
        label="Rotate right"
        onClick={() => onRotate(-1)}
      />
      {onRaise && (
        <>
          <SkIconButton
            size="compact"
            icon="up"
            dir="up"
            label={`Raise ${RAISE_STEP} cm`}
            onClick={() => onRaise(RAISE_STEP)}
          />
          <SkIconButton
            size="compact"
            icon="down"
            dir="down"
            label={`Lower ${RAISE_STEP} cm`}
            onClick={() => onRaise(-RAISE_STEP)}
          />
        </>
      )}
      <SkIconButton size="compact" icon="duplicate" label="Duplicate" onClick={onDuplicate} />
      <SkIconButton size="compact" icon="delete" hit="puff" label="Delete" onClick={onDelete} />
      <SkIconButton
        size="compact"
        icon="info"
        label="Open piece page"
        title="Piece page"
        href={href}
      />
      <SkIconButton
        size="compact"
        icon="more"
        label="More: open the furniture panel"
        title="More"
        onClick={onMore}
      />
    </div>
  );
}

export function PieceToolbar({
  name,
  typeName,
  href,
  curtain,
  onDetails,
  onClose,
}: {
  name: string;
  typeName: string;
  href?: string | undefined;
  curtain?: CurtainOf | undefined;
  onDetails(): void;
  onClose(): void;
}) {
  return (
    <div className="item-toolbar piece-toolbar" role="toolbar" aria-label={`${name}: piece`}>
      <SkButton
        className="item-toolbar-name"
        size="compact"
        appearance="clear"
        aria-label={`${name}: details`}
        onClick={onDetails}
      >
        {name} <span className="piece-type">· {typeName}</span>
      </SkButton>
      {href && (
        <SkButton
          size="compact"
          variant="secondary"
          aria-label={`Open piece page: ${name}`}
          href={href}
        >
          Open piece page
        </SkButton>
      )}
      <SkClose thing="selection" onClose={onClose} />
      {curtain && (
        <div className="piece-toolbar-row">
          <CurtainSlider curtain={curtain} />
        </div>
      )}
    </div>
  );
}
