const HELD = /\/(?:[^/]*\.glb|[^/]*-coat-[^/]*\.webp|sakuga-toggle-frames-[^/]*\.webp)$/;

export const COLD_START = {
  early: 'API requests sent before the main chunk had arrived',
  late: 'scripts requested after the main chunk had arrived, under the loading screen',
  requests: 'requests made under the loading screen',
  api: 'API requests made under the loading screen',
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
  return {
    main: document.querySelector('script[type=module][src]')?.src,
    bootGoneAt: window.__bootGoneAt,
    resources: performance
      .getEntriesByType('resource')
      .map(({ name, startTime, responseEnd }) => ({ name, startTime, responseEnd })),
  };
}

export function lateScripts({ main, bootGoneAt, resources }) {
  const arrived = resources.find((resource) => resource.name === main)?.responseEnd;
  return resources
    .filter((resource) => new URL(resource.name).pathname.endsWith('.js'))
    .filter((resource) => resource.startTime >= arrived && resource.startTime < bootGoneAt)
    .map((resource) => new URL(resource.name).pathname.split('/').pop());
}

export function coldStartCounts({ main, bootGoneAt, resources }) {
  const of = (url) => resources.find((resource) => resource.name === url);
  const arrived = of(main)?.responseEnd;
  if (!(arrived > 0)) throw new Error(`the page did not time its main chunk (${main})`);
  if (!(bootGoneAt > 0)) throw new Error('the loading screen was not seen to go');
  const path = (resource) => new URL(resource.name).pathname;
  const before = (resource, time) => resource !== undefined && resource.startTime < time;
  const under = resources.filter((resource) => before(resource, bootGoneAt));
  const api = under.filter((resource) => path(resource).startsWith('/api/'));
  return {
    [COLD_START.early]: api.filter((resource) => before(resource, arrived)).length,
    [COLD_START.late]: lateScripts({ main, bootGoneAt, resources }).length,
    [COLD_START.requests]: under.length,
    [COLD_START.api]: api.length,
    [COLD_START.held]: under.filter((resource) => HELD.test(path(resource))).length,
  };
}
