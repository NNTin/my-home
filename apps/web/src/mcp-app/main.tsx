import { extend } from '@react-three/fiber';
import { createRoot } from 'react-dom/client';
import { provideCatalog } from '@my-home/shared';
import { allTypes } from '@my-home/shared/all-types';
import '../catalog-pieces/builders';
import { chunkLoaded } from '../published/states';
import { createBridge, windowPort } from './bridge';
import { createViewer } from './controller';
import { VIEWER_THREE } from './elements';
import { createPictures, PICTURES_VIEW } from './pictures';
import { PicturesApp } from './PicturesApp';
import { ViewerApp } from './ViewerApp';
import '../hud/tokens.css';
import './viewer.css';

provideCatalog(allTypes);

extend(VIEWER_THREE);

const root = createRoot(document.getElementById('root')!);
if (document.documentElement.dataset.view === PICTURES_VIEW) {
  const pictures = createPictures((handlers) => createBridge(windowPort(window), handlers));
  root.render(<PicturesApp pictures={pictures} />);
  void pictures.start();
} else {
  const viewer = createViewer((handlers) => createBridge(windowPort(window), handlers));
  root.render(<ViewerApp viewer={viewer} />);
  void viewer.start();
}
chunkLoaded('mcp-app');
