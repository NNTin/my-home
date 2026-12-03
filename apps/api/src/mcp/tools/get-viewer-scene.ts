import { ViewerScene } from '@my-home/shared/viewer';
import { z } from 'zod';
import { defineTool } from '../registry';
import { HomeIdInput } from './inputs';

export const getViewerScene = defineTool({
  name: 'get_viewer_scene',
  title: 'Scene of the viewer',
  description:
    'The geometry the 3D viewer of show_home draws. It is for the viewer, not for answering questions: use get_home, list_rooms and the other tools for those.',
  scope: 'home:read',
  input: z.strictObject({ homeId: HomeIdInput }),
  output: ViewerScene,
  ui: { visibility: ['app'] },
  async run({ reader, renderer }, { homeId }) {
    const scene = await reader.viewerScene(homeId);
    renderer?.warm(scene);
    return scene;
  },
});
