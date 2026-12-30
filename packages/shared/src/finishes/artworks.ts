export interface Artwork {
  name: string;
  imageId: string;
  width: number;
  height: number;
}

export const ARTWORKS = {
  'living-room-print': {
    name: "The living room's framed print",
    imageId: 'ai-16d011dc-a543-4a5b-a62c-c417d5781c58',
    width: 0.48,
    height: 0.67,
  },
} as const satisfies Record<string, Artwork>;

export type ArtworkId = keyof typeof ARTWORKS;

export const ARTWORK_IDS = Object.keys(ARTWORKS) as ArtworkId[];

export const isArtworkId = (value: unknown): value is ArtworkId =>
  typeof value === 'string' && Object.hasOwn(ARTWORKS, value);
