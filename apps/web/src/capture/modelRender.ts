import type { GeneratedImage } from '@my-home/shared';
import { deployedCommit, type GeneratedImagesApi } from '../api';
import { attempt, savedOrThrow } from '../save';
import { modelRenderMeta, shotOf, type RenderModel, type ShotPhoto } from '../photos/modelRender';

export async function keepModelRender({
  homeId,
  photo,
  render,
  api,
  commit = deployedCommit,
  supersedesId,
}: {
  homeId: string;
  photo: ShotPhoto;
  render: RenderModel;
  api: Pick<GeneratedImagesApi, 'upload'>;
  commit?(): Promise<string | null | undefined>;
  supersedesId?: GeneratedImage['id'] | undefined;
}): Promise<GeneratedImage> {
  const shot = shotOf(photo);
  const [image, deployed] = await Promise.all([render(shot), commit()]);
  const meta = modelRenderMeta(photo, shot, deployed ?? null, supersedesId);
  return savedOrThrow(await attempt(() => api.upload(homeId, meta, image)));
}
