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
  'living-room-pair-south': {
    name: "The south panel of the living room's two-panel canvas",
    imageId: 'ai-b2fccc55-edd3-4a93-a6d4-c8eee9daa7fb',
    width: 0.5,
    height: 0.7,
  },
  'living-room-pair-north': {
    name: "The north panel of the living room's two-panel canvas",
    imageId: 'ai-534e7adb-6a5f-465a-ad4d-8b3325626c37',
    width: 0.5,
    height: 0.7,
  },
} as const satisfies Record<string, Artwork>;

export type ArtworkId = keyof typeof ARTWORKS;

export const ARTWORK_IDS = Object.keys(ARTWORKS) as ArtworkId[];

export const isArtworkId = (value: unknown): value is ArtworkId =>
  typeof value === 'string' && Object.hasOwn(ARTWORKS, value);
