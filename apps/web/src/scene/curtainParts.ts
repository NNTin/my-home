import type { ParamValues } from '@my-home/shared';
import { pieces } from '../catalog/registry';
import type { Part, PieceContext } from '../catalog/types';

export interface CurtainUse {
  typeId: string;
  values: ParamValues;
  context: PieceContext;
}

export const isCurtainPanel = (part: Part): boolean =>
  part.role === 'curtain' && part.shape === 'sheet';

export const curtainPanels = ({ typeId, values, context }: CurtainUse, closed: number): Part[] =>
  (pieces.get(typeId)?.parts({ ...values, curtainClosed: closed }, context) ?? []).filter(
    isCurtainPanel,
  );
