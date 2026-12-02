import { createRoot } from 'react-dom/client';
import { chunkLoaded } from '../published/states';
import { createBridge, windowPort } from './bridge';
import { createViewer } from './controller';
import { ViewerApp } from './ViewerApp';
import '../hud/tokens.css';
import './viewer.css';

const viewer = createViewer((handlers) => createBridge(windowPort(window), handlers));
createRoot(document.getElementById('root')!).render(<ViewerApp viewer={viewer} />);
void viewer.start();
chunkLoaded('mcp-app');
