import {
  BootstrapResponse,
  bootstrapUrl,
  ApiError,
  CatalogUsageResponse,
  HomeModel,
  LiveResponse,
  ListHomesResponse,
  ListHistoryResponse,
  ListNotesResponse,
  ListOpeningOverridesResponse,
  ListPlacementsResponse,
  ListUsesResponse,
  Note,
  OpeningOverride,
  UndoResponse,
  WhoAmIResponse,
  EmptyTrashResponse,
  CreateGeneratedImageMeta,
  GeneratedImage,
  HomeSettings,
  ImageGenerationLimit,
  ListGeneratedImagesResponse,
  ListPhotoRequestsResponse,
  ListPhotosResponse,
  Photo,
  type PhotoId,
  PhotoPoseHistoryResponse,
  PhotoRequest,
  Placement,
  TrashResponse,
  UndoPhotoPoseResponse,
  CreateNoteBody,
  UpdateGeneratedImageBody,
  UpdateNoteBody,
  type GeneratedImageStatus,
  type CreatePhotoMeta,
  PutOpeningOverrideBody,
  type Subject,
  AgentSpotsResponse,
  CreatePlacementBody,
  PutHomeSettingsBody,
  UpdatePhotoBody,
  UpdatePlacementBody,
} from '@my-home/shared';
import { ACCESS_STATUS_PATH, AccessStatus } from '@my-home/shared/access-status';
import { ApiRequestError, request, sent } from './request';

export * from './request';

const homeUrl = (id: string) => `/api/homes/${encodeURIComponent(id)}`;

export async function deployedCommit(signal?: AbortSignal): Promise<string | undefined> {
  try {
    const answer = await fetch('/api/health/live', signal ? { signal } : {});
    const live = LiveResponse.safeParse(await answer.json());
    return live.success ? (live.data.commit ?? undefined) : undefined;
  } catch {
    return undefined;
  }
}

const unread = { parse: (value: unknown) => value };

export async function fetchBootstrap(
  homeId: string | null,
  { signal, catalogue }: { signal?: AbortSignal; catalogue?: Promise<void> } = {},
): Promise<BootstrapResponse> {
  const [body] = await Promise.all([
    request('GET', bootstrapUrl(homeId), unread, { signal }),
    catalogue,
  ]);
  return BootstrapResponse.parse(body);
}

export const fetchHomes = (signal?: AbortSignal): Promise<ListHomesResponse> =>
  request('GET', '/api/homes', ListHomesResponse, { signal });

export const fetchHome = (id: string, signal?: AbortSignal): Promise<HomeModel> =>
  request('GET', homeUrl(id), HomeModel, { signal });

export const accessStatusApi = {
  get: (signal?: AbortSignal): Promise<AccessStatus> =>
    request('GET', ACCESS_STATUS_PATH, AccessStatus, { signal }),
};

export const catalogApi = {
  usage: (signal?: AbortSignal) =>
    request('GET', '/api/catalog/usage', CatalogUsageResponse, { signal }),
};

export const homeSettingsApi = {
  get: (homeId: string, signal?: AbortSignal) =>
    request('GET', `${homeUrl(homeId)}/settings`, HomeSettings, { signal }),
  put: (homeId: string, body: PutHomeSettingsBody) =>
    request('PUT', `${homeUrl(homeId)}/settings`, HomeSettings, {
      body: sent(PutHomeSettingsBody, body),
    }),
};
export type HomeSettingsApi = typeof homeSettingsApi;

const placementUrl = (homeId: string, id: string) =>
  `${homeUrl(homeId)}/placements/${encodeURIComponent(id)}`;

export const placementsApi = {
  list: (homeId: string, signal?: AbortSignal) =>
    request('GET', `${homeUrl(homeId)}/placements?include=removed`, ListPlacementsResponse, {
      signal,
    }),
  create: (homeId: string, body: CreatePlacementBody) =>
    request('POST', `${homeUrl(homeId)}/placements`, Placement, {
      body: sent(CreatePlacementBody, body),
    }),
  update: (homeId: string, id: string, body: UpdatePlacementBody) =>
    request('PATCH', placementUrl(homeId, id), Placement, {
      body: sent(UpdatePlacementBody, body),
    }),
  remove: (homeId: string, id: string, version: number) =>
    request('DELETE', `${placementUrl(homeId, id)}?version=${version}`, Placement),
  restore: (homeId: string, id: string) =>
    request('POST', `${placementUrl(homeId, id)}/restore`, Placement),
};
export type PlacementsApi = typeof placementsApi;

export const agentSpotsApi = {
  get: (homeId: string, signal?: AbortSignal) =>
    request('GET', `${homeUrl(homeId)}/agent-spots`, AgentSpotsResponse, { signal }),
};

export const openingOverridesApi = {
  list: (homeId: string, signal?: AbortSignal) =>
    request('GET', `${homeUrl(homeId)}/opening-overrides`, ListOpeningOverridesResponse, {
      signal,
    }),
  put: (homeId: string, useId: string, body: PutOpeningOverrideBody) =>
    request(
      'PUT',
      `${homeUrl(homeId)}/opening-overrides/${encodeURIComponent(useId)}`,
      OpeningOverride,
      { body: sent(PutOpeningOverrideBody, body) },
    ),
};
export type OpeningOverridesApi = typeof openingOverridesApi;

const oneUseUrl = (homeId: string, useId: string) =>
  `${homeUrl(homeId)}/uses/${encodeURIComponent(useId)}`;

export const usesApi = {
  whoami: (signal?: AbortSignal) => request('GET', '/api/whoami', WhoAmIResponse, { signal }),
  list: (homeId: string, typeId: string, signal?: AbortSignal) =>
    request(
      'GET',
      `${homeUrl(homeId)}/uses?typeId=${encodeURIComponent(typeId)}`,
      ListUsesResponse,
      { signal },
    ),
  history: (homeId: string, useId: string, signal?: AbortSignal) =>
    request('GET', `${oneUseUrl(homeId, useId)}/history`, ListHistoryResponse, { signal }),
  undo: (homeId: string, useId: string, entryId: string) =>
    request(
      'POST',
      `${oneUseUrl(homeId, useId)}/history/${encodeURIComponent(entryId)}/undo`,
      UndoResponse,
    ),
};
export type UsesApi = typeof usesApi;

const subjectQuery = (subject: Subject) => encodeURIComponent(`${subject.kind}:${subject.id}`);

export const notesApi = {
  list: (subject: Subject, homeId?: string, signal?: AbortSignal) =>
    request(
      'GET',
      `/api/notes?subject=${subjectQuery(subject)}${
        homeId === undefined ? '' : `&homeId=${encodeURIComponent(homeId)}`
      }`,
      ListNotesResponse,
      { signal },
    ),
  create: (body: CreateNoteBody) =>
    request('POST', '/api/notes', Note, { body: sent(CreateNoteBody, body) }),
  update: (id: string, body: string) =>
    request('PATCH', `/api/notes/${encodeURIComponent(id)}`, Note, {
      body: sent(UpdateNoteBody, { body }),
    }),
  remove: (id: string) => request('DELETE', `/api/notes/${encodeURIComponent(id)}`, undefined),
};
export type NotesApi = typeof notesApi;

const photoUrl = (id: string) => `/api/photos/${encodeURIComponent(id)}`;

async function uploadPhoto(
  homeId: string,
  meta: CreatePhotoMeta,
  image: Blob,
  onProgress?: (fraction: number) => void,
): Promise<Photo> {
  await request('GET', '/api/whoami', WhoAmIResponse);
  return sendPhoto(homeId, meta, image, onProgress);
}

function sendPhoto(
  homeId: string,
  meta: CreatePhotoMeta,
  image: Blob,
  onProgress?: (fraction: number) => void,
): Promise<Photo> {
  const url = `${homeUrl(homeId)}/photos`;
  const form = new FormData();
  form.set('meta', JSON.stringify(meta));
  form.set('image', image, 'photo');
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const fail = (message: string, body?: unknown) =>
      reject(new ApiRequestError(`POST ${url} failed: ${message}`, xhr.status, body));
    xhr.open('POST', url);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) onProgress?.(e.loaded / e.total);
    };
    xhr.onerror = () => fail('no connection to the server (offline, or the sign-in has expired)');
    xhr.onabort = () => fail('cancelled');
    xhr.onload = () => {
      let json: unknown;
      try {
        json = JSON.parse(xhr.responseText);
      } catch {
        json = undefined;
      }
      if (xhr.status < 200 || xhr.status >= 300) {
        const error = ApiError.safeParse(json);
        if (error.success) return fail(error.data.message, json);
        return fail(xhr.status === 413 ? '413, the photo is too large' : String(xhr.status), json);
      }
      if (json === undefined) return fail('the sign-in has expired: reload the page');
      const photo = Photo.safeParse(json);
      if (photo.success) resolve(photo.data);
      else fail('unexpected response', json);
    };
    xhr.send(form);
  });
}

export const PHOTO_PAGE_SIZE = 500;

const requestUrl = (id: string) => `/api/photo-requests/${encodeURIComponent(id)}`;

export const photosApi = {
  upload: uploadPhoto,
  async list(homeId: string, signal?: AbortSignal): Promise<ListPhotosResponse> {
    const items: Photo[] = [];
    for (;;) {
      const url = `${homeUrl(homeId)}/photos?limit=${PHOTO_PAGE_SIZE}&offset=${items.length}`;
      const page = await request('GET', url, ListPhotosResponse, { signal });
      items.push(...page.items);
      if (items.length >= page.total || page.items.length === 0)
        return { items, total: items.length };
    }
  },
  update: (id: PhotoId, body: UpdatePhotoBody) =>
    request('PATCH', photoUrl(id), Photo, { body: sent(UpdatePhotoBody, body) }),
  poseHistory: (id: string, signal?: AbortSignal) =>
    request('GET', `${photoUrl(id)}/pose-history`, PhotoPoseHistoryResponse, { signal }),
  undoPose: (id: string, changeId: string) =>
    request(
      'POST',
      `${photoUrl(id)}/pose-history/${encodeURIComponent(changeId)}/undo`,
      UndoPhotoPoseResponse,
    ),
  remove: (id: string) => request('DELETE', photoUrl(id), Photo),
  restore: (id: string) => request('POST', `${photoUrl(id)}/restore`, Photo),
  purge: (id: string) => request('POST', `${photoUrl(id)}/purge`, undefined),
  imageUrl: (id: string) => `${photoUrl(id)}/image`,
  thumbnailUrl: (id: string) => `${photoUrl(id)}/thumbnail`,

  requests: (homeId: string, signal?: AbortSignal) =>
    request('GET', `${homeUrl(homeId)}/photo-requests?status=all`, ListPhotoRequestsResponse, {
      signal,
    }),
  cancelRequest: (id: string) => request('POST', `${requestUrl(id)}/cancel`, PhotoRequest),
  reopenRequest: (id: string) => request('POST', `${requestUrl(id)}/reopen`, PhotoRequest),
  removeRequest: (id: string) => request('DELETE', requestUrl(id), PhotoRequest),
  restoreRequest: (id: string) => request('POST', `${requestUrl(id)}/restore`, PhotoRequest),
  purgeRequest: (id: string) => request('POST', `${requestUrl(id)}/purge`, undefined),

  trash: (homeId: string, signal?: AbortSignal) =>
    request('GET', `${homeUrl(homeId)}/trash`, TrashResponse, { signal }),
  emptyTrash: (homeId: string) =>
    request('POST', `${homeUrl(homeId)}/trash/empty`, EmptyTrashResponse),
};
export type PhotosApi = typeof photosApi;

const generatedUrl = (id: string) => `/api/generated-images/${encodeURIComponent(id)}`;

export const generatedImagesApi = {
  upload(homeId: string, meta: CreateGeneratedImageMeta, image: Blob): Promise<GeneratedImage> {
    const form = new FormData();
    form.set('meta', JSON.stringify(CreateGeneratedImageMeta.parse(meta)));
    form.set('image', image, 'image');
    return request('POST', `${homeUrl(homeId)}/generated-images`, GeneratedImage, { form });
  },
  async list(homeId: string, signal?: AbortSignal): Promise<GeneratedImage[]> {
    const items: GeneratedImage[] = [];
    for (;;) {
      const url = `${homeUrl(homeId)}/generated-images?limit=${PHOTO_PAGE_SIZE}&offset=${items.length}`;
      const page = await request('GET', url, ListGeneratedImagesResponse, { signal });
      items.push(...page.items);
      if (items.length >= page.total || page.items.length === 0) return items;
    }
  },
  setStatus: (id: string, version: number, status: GeneratedImageStatus) =>
    request('PATCH', generatedUrl(id), GeneratedImage, {
      body: sent(UpdateGeneratedImageBody, { version, status }),
    }),
  remove: (id: string) => request('DELETE', generatedUrl(id), GeneratedImage),
  restore: (id: string) => request('POST', `${generatedUrl(id)}/restore`, GeneratedImage),
  purge: (id: string) => request('POST', `${generatedUrl(id)}/purge`, undefined),
  imageUrl: (id: string) => `${generatedUrl(id)}/image`,
  thumbnailUrl: (id: string) => `${generatedUrl(id)}/thumbnail`,
  textureUrl: (id: string) => `${generatedUrl(id)}/texture`,
};
export type GeneratedImagesApi = typeof generatedImagesApi;

export const imageGenerationApi = {
  get: (signal?: AbortSignal) =>
    request('GET', '/api/image-generation/limit', ImageGenerationLimit, { signal }),
  clear: () => request('DELETE', '/api/image-generation/limit', ImageGenerationLimit),
};
export type ImageGenerationApi = typeof imageGenerationApi;
