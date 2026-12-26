const HELD = /\/(?:[^/]*\.glb|[^/]*-coat-[^/]*\.webp|sakuga-toggle-frames-[^/]*\.webp)$/;

export const COLD_START = {
  early: 'API requests sent before the main chunk had arrived',
  late: 'chunks of the first view requested after the main chunk had arrived',
  held: "files of the pets and of the toggle's frames requested under the loading screen",
};

export function watchBoot() {
  new MutationObserver((_changes, watch) => {
    if (document.documentElement?.getAttribute('data-app-boot') !== 'gone') return;
    window.__bootGoneAt = performance.now();
    watch.disconnect();
  }).observe(document, { attributes: true, attributeFilter: ['data-app-boot'], subtree: true });
}

export function readColdStart() {
  const hrefs = JSON.parse(document.querySelector('script[data-chunks]')?.dataset.chunks ?? 'null');
  return {
    main: document.querySelector('script[type=module][src]')?.src,
    chunks: hrefs?.map((href) => new URL(href, window.location.href).href),
    bootGoneAt: window.__bootGoneAt,
    resources: performance
      .getEntriesByType('resource')
      .map(({ name, startTime, responseEnd }) => ({ name, startTime, responseEnd })),
  };
}

export function coldStartCounts({ main, chunks, bootGoneAt, resources }) {
  const of = (url) => resources.find((resource) => resource.name === url);
  const arrived = of(main)?.responseEnd;
  if (!(arrived > 0)) throw new Error(`the page did not time its main chunk (${main})`);
  if (!chunks) throw new Error('index.html names no chunks of the first view');
  if (!(bootGoneAt > 0)) throw new Error('the loading screen was not seen to go');
  const path = (resource) => new URL(resource.name).pathname;
  const before = (resource, time) => resource !== undefined && resource.startTime < time;
  return {
    [COLD_START.early]: resources.filter(
      (resource) => path(resource).startsWith('/api/') && before(resource, arrived),
    ).length,
    [COLD_START.late]: chunks.filter((url) => !before(of(url), arrived)).length,
    [COLD_START.held]: resources.filter(
      (resource) => HELD.test(path(resource)) && before(resource, bootGoneAt),
    ).length,
  };
}
