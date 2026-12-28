import { fileURLToPath } from 'node:url';

export const migrationsFolder = fileURLToPath(new URL('../drizzle', import.meta.url));

export const mediaMigrationsFolder = fileURLToPath(new URL('../media-migrations', import.meta.url));

export const userdataMigrationsFolder = fileURLToPath(
  new URL('../userdata-migrations', import.meta.url),
);

export const accessMigrationsFolder = fileURLToPath(
  new URL('../access-migrations', import.meta.url),
);

export const diagnosticsMigrationsFolder = fileURLToPath(
  new URL('../diagnostics-migrations', import.meta.url),
);

export const homesFolder = fileURLToPath(new URL('../../../data/homes', import.meta.url));

const homeFile = (name: string) =>
  fileURLToPath(new URL(`../../../data/homes/${name}`, import.meta.url));

export const defaultHomeFile = homeFile('home.json');

export const defaultSeedFiles = [defaultHomeFile];

export const viewerFiles = [
  fileURLToPath(new URL('../mcp-app/viewer.html', import.meta.url)),
  fileURLToPath(new URL('../../web/mcp-app/dist/viewer.html', import.meta.url)),
];

export const hostPageFiles = [
  fileURLToPath(new URL('../mcp-app/host.js', import.meta.url)),
  fileURLToPath(new URL('../../web/src/mcp-app/host/host.js', import.meta.url)),
];
