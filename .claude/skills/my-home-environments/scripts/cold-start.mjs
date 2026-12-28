const HELD = /\/(?:[^/]*\.glb|[^/]*-coat-[^/]*\.webp|sakuga-toggle-frames-[^/]*\.webp)$/;
const TEXTURE = /\/(?:color|normal|roughness)-(?:512|1024)(?:-[^/]*)?\.webp$/;

const STANDING = /^\/api\/(?:health\/|homes\/[^/]+\/live\/)/;
export const heldBack = (pathname) => HELD.test(pathname);

export const COLD_START = {
  early: 'API requests sent before the main chunk had arrived',
  late: 'scripts requested after the main chunk had arrived, under the loading screen',
  api: 'API requests made under the loading screen',
  held: "files of the pets and of the toggle's frames requested under the loading screen",
  textures: 'texture files the first view asked for',
  textureBytes: 'bytes of the texture files the first view asked for',
};

export const CATALOGUE_COLD = "scripts of the 3D packages requested by the catalogue's cold load";
const PACKAGES_3D = /^viewer-vendor-[^/]*\.js$/;

export function catalogueLoad({ resources }) {
  const scripts = resources
    .map((resource) => ({ ...resource, pathname: new URL(resource.name).pathname }))
    .filter((resource) => resource.pathname.endsWith('.js'));
  const files = scripts.map((resource) => resource.pathname.split('/').pop());
  return {
    scripts: scripts.length,
    sentBytes: scripts.reduce((sum, resource) => sum + (resource.transferSize ?? 0), 0),
    packages3d: files.filter((file) => PACKAGES_3D.test(file)),
  };
}

export const FIRST_THUMBNAIL = {
  cold: "from the catalogue's start to its first thumbnail, cold",
  cached: "from the catalogue's start to its first thumbnail, its scripts and thumbnails cached",
};

export const firstThumbnailTimed = (device, slowdown, load) =>
  `on a ${device}, CPU ${slowdown}x slower: ${FIRST_THUMBNAIL[load]}`;

export function watchThumbnails() {
  const seen = { firstAt: undefined };
  const clock = performance;
  window.__firstThumbnail = seen;
  document.addEventListener(
    'load',
    ({ target }) => {
      if (seen.firstAt !== undefined || target?.tagName !== 'IMG') return;
      if (!target.src.startsWith('blob:') || !target.closest('.catalog-thumb')) return;
      seen.firstAt = clock.now();
    },
    true,
  );
}

export const firstThumbnailAt = () => window.__firstThumbnail?.firstAt;

export function watchBoot() {
  const seen = { resources: [], usableAt: undefined, bootGoneAt: undefined };
  const clock = performance;
  window.__coldStart = seen;
  new PerformanceObserver((list) => {
    for (const { name, startTime, responseEnd, transferSize, encodedBodySize } of list.getEntries())
      seen.resources.push({ name, startTime, responseEnd, transferSize, encodedBodySize });
  }).observe({ type: 'resource', buffered: true });
  new MutationObserver((_changes, watch) => {
    const boot = document.documentElement?.getAttribute('data-app-boot');
    if (boot !== 'ending' && boot !== 'gone') return;
    seen.usableAt ??= clock.now();
    if (boot !== 'gone') return;
    seen.bootGoneAt = clock.now();
    watch.disconnect();
  }).observe(document, { attributes: true, attributeFilter: ['data-app-boot'], subtree: true });
}

export function readColdStart() {
  return {
    main: document.querySelector('script[type=module][src]')?.src,
    ...window.__coldStart,
  };
}

export function lateScripts({ main, bootGoneAt, resources }) {
  const arrived = resources.find((resource) => resource.name === main)?.responseEnd;
  return resources
    .filter((resource) => new URL(resource.name).pathname.endsWith('.js'))
    .filter((resource) => resource.startTime >= arrived && resource.startTime < bootGoneAt)
    .map((resource) => new URL(resource.name).pathname.split('/').pop());
}

export function requestsUnder({ bootGoneAt, resources }) {
  return resources.filter(
    (resource) =>
      resource.startTime < bootGoneAt && !STANDING.test(new URL(resource.name).pathname),
  ).length;
}

export function coldStartCounts({ main, bootGoneAt, resources }) {
  const of = (url) => resources.find((resource) => resource.name === url);
  const arrived = of(main)?.responseEnd;
  if (!(arrived > 0)) throw new Error(`the page did not time its main chunk (${main})`);
  if (!(bootGoneAt > 0)) throw new Error('the loading screen was not seen to go');
  const path = (resource) => new URL(resource.name).pathname;
  const before = (resource, time) => resource !== undefined && resource.startTime < time;
  const under = resources.filter(
    (resource) => before(resource, bootGoneAt) && !STANDING.test(path(resource)),
  );
  const api = under.filter((resource) => path(resource).startsWith('/api/'));
  const textures = resources.filter((resource) => TEXTURE.test(path(resource)));
  return {
    [COLD_START.early]: api.filter((resource) => before(resource, arrived)).length,
    [COLD_START.late]: lateScripts({ main, bootGoneAt, resources }).length,
    [COLD_START.api]: api.length,
    [COLD_START.held]: under.filter((resource) => HELD.test(path(resource))).length,
    [COLD_START.textures]: textures.length,
    [COLD_START.textureBytes]: textures.reduce(
      (sum, resource) => sum + (resource.encodedBodySize ?? 0),
      0,
    ),
  };
}
