import {
  type GeneratedImage,
  ListGeneratedImagesResponse,
  ListPhotosResponse,
  type Photo,
} from '@my-home/shared';
import type { z } from 'zod';
import { type Api, everyPage, PAGE, type Page, rawItems } from '../client/api';

export interface Listed<T> {
  readonly items: T[];
  readonly raw: unknown[];
}

async function listAll<T>(
  api: Api,
  path: string,
  filters: string,
  schema: z.ZodType<Page<T>>,
): Promise<Listed<T>> {
  const raw: unknown[] = [];
  const items = await everyPage(async (offset) => {
    const page = await api.get(
      schema,
      `${path}?limit=${PAGE}&offset=${offset}${filters ? `&${filters}` : ''}`,
    );
    raw.push(...rawItems(page));
    return page.value;
  });
  return { items, raw };
}

export function listPhotos(api: Api, home: string, filters = ''): Promise<Listed<Photo>> {
  return listAll<Photo>(api, `/api/homes/${home}/photos`, filters, ListPhotosResponse);
}

export function listGenerated(
  api: Api,
  home: string,
  filters = '',
): Promise<Listed<GeneratedImage>> {
  return listAll<GeneratedImage>(
    api,
    `/api/homes/${home}/generated-images`,
    filters,
    ListGeneratedImagesResponse,
  );
}
