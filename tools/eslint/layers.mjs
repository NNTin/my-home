export const packages = [
  {
    root: 'apps/web',
    layers: [
      ['scope', 'published'],
      ['geom', 'keys', 'loading', 'routing', 'api', 'beautiful', 'storage', 'native'],
      ['save'],
      ['hud'],
      ['catalog', 'vision'],
      ['builder'],
      ['editor'],
      ['finishes', 'lighting'],
      ['placements', 'editMode', 'quality', 'compass', 'measure'],
      ['photos'],
      ['walk', 'photos-panel'],
      ['overlay', 'capture', 'android-app'],
      ['scene'],
      ['views'],
      ['render-mode', 'catalog-page', 'hud-measure', 'connect-page', 'mcp-app', 'android-measure'],
      ['piece-page'],
      ['(root)'],
    ],
    lazy: [
      'beautiful/render-beautiful',
      'views/render-views',
      'photos-panel/PhotosPanel',
      'capture/capture',
      'android-app/AndroidApp',
      'render-mode/render-path',
      'render-mode/render-denoise',
      'catalog-page/CatalogPage',
      'hud-measure/hud-measure',
      'piece-page/PiecePage',
      'connect-page/ConnectPage',
      'mcp-app/main',
      'android-measure/android-measure',
      'android-measure/hands/android-hands',
      'android-measure/locate/android-locate',
    ],
  },
  {
    root: 'apps/api',
    layers: [
      ['core', 'paths.ts'],
      ['photos', 'write'],
      ['db'],
      ['routes', 'read'],
      ['mcp'],
      ['(root)'],
    ],
    lazy: [],
  },
  {
    root: 'packages/shared',
    layers: [['finishes', 'access', 'android'], ['catalog'], ['model'], ['viewer'], ['(root)']],
    lazy: [],
  },
];

export const sharedEntries = [
  '@my-home/shared',
  '@my-home/shared/access',
  '@my-home/shared/access-status',
  '@my-home/shared/android',
  '@my-home/shared/finish-listing',
  '@my-home/shared/viewer',
];

export const testData = ['data/homes', 'packages/shared/test-fixtures'];
