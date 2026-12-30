import { z } from 'zod';

export const PIECE_MODEL_IDS = ['electric.emeet-pixy'] as const;
export const PieceModelId = z.enum(PIECE_MODEL_IDS);
export type PieceModelId = z.infer<typeof PieceModelId>;

export interface PieceModelSize {
  width: number;
  height: number;
  depth: number;
}

export const PIECE_MODEL_SIZES: Readonly<Record<PieceModelId, PieceModelSize>> = {
  'electric.emeet-pixy': { width: 0.056, height: 0.092, depth: 0.055 },
};

export const MODEL_TURN = Math.PI;
