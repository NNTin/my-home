import sharp from 'sharp';
import { appearances } from './appearance';
import { loadModels } from './models';
import { masksServer, type Look } from './server';

const { PORT = '3200', HOST = '0.0.0.0', MODELS_DIR = 'model-files', THREADS = '2' } = process.env;

sharp.concurrency(1);
sharp.cache(false);

let look: Look | null = null;
const server = masksServer({ look: () => look });
server.listen(Number(PORT), HOST, () => console.log(`masks listens on ${PORT}`));
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => {
    server.close(() => process.exit(0));
    server.closeIdleConnections();
  });

const from = performance.now();
const { masker, embedder } = await loadModels(MODELS_DIR, Number(THREADS));
look = appearances(masker, embedder);
console.log(`masks: models loaded in ${Math.round(performance.now() - from)} ms`);
