import { z } from 'zod';
import { GeneratedImage } from './generated-images';
import { Photo, PhotoRequest } from './photos';

export const TrashResponse = z.object({
  photos: z.array(Photo),
  requests: z.array(PhotoRequest),
  generatedImages: z.array(GeneratedImage).optional(),
  retentionDays: z.number().positive(),
});
export type TrashResponse = z.infer<typeof TrashResponse>;

export const EmptyTrashResponse = z.object({
  purgedPhotos: z.number().int().nonnegative(),
  purgedRequests: z.number().int().nonnegative(),
  purgedGeneratedImages: z.number().int().nonnegative().optional(),
});
export type EmptyTrashResponse = z.infer<typeof EmptyTrashResponse>;
