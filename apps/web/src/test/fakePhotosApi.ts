import type { PhotosApi } from '../api';

const unfaked = (name: keyof PhotosApi) => () =>
  Promise.reject(new Error(`photosApi.${name} is not faked in this test`));

export function fakePhotosApi(faked: Partial<PhotosApi> = {}): PhotosApi {
  return {
    upload: unfaked('upload'),
    list: unfaked('list'),
    update: unfaked('update'),
    poseHistory: unfaked('poseHistory'),
    undoPose: unfaked('undoPose'),
    remove: unfaked('remove'),
    restore: unfaked('restore'),
    purge: unfaked('purge'),
    imageUrl: (id) => `/photos/${id}/image`,
    thumbnailUrl: (id) => `/photos/${id}/thumbnail`,
    requests: unfaked('requests'),
    cancelRequest: unfaked('cancelRequest'),
    reopenRequest: unfaked('reopenRequest'),
    removeRequest: unfaked('removeRequest'),
    restoreRequest: unfaked('restoreRequest'),
    purgeRequest: unfaked('purgeRequest'),
    trash: unfaked('trash'),
    emptyTrash: unfaked('emptyTrash'),
    ...faked,
  };
}
