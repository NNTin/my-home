import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const requested = (html) => {
  const named = [...html.matchAll(/(?:src|href)="\/(assets\/[^"]+\.js)"/g)].map((m) => m[1]);
  const early = [...html.matchAll(/data-chunks='([^']*)'/g)].flatMap((m) =>
    JSON.parse(m[1].replaceAll('&#39;', "'").replaceAll('&amp;', '&')).map((file) =>
      file.replace(/^\//, ''),
    ),
  );
  return new Set([...named, ...early]);
};

export function routeChecks({ dist, reportFile, budget, gzipped, raw, staticImports, kB }) {
  const report = existsSync(reportFile) ? JSON.parse(readFileSync(reportFile, 'utf8')) : undefined;
  const chunkOf = (module) =>
    report?.find((chunk) => Object.keys(chunk.modules).some((id) => id.endsWith(module)))?.file;
  const closure = (roots) => {
    const reached = new Set(roots);
    for (const file of reached) for (const next of staticImports(file)) reached.add(next);
    return [...reached];
  };
  const sent = (file) =>
    existsSync(path.join(dist, `${file}.br`)) ? raw(`${file}.br`) : gzipped(file);

  function measured(route, entry, initial, html, failures) {
    const homes = entry.modules.map((module) => [module, chunkOf(module)]);
    for (const [module, home] of homes)
      if (!home) failures.push(`the route ${route} names ${module}, which is in no chunk`);
    const files = closure([...initial, ...homes.flatMap(([, home]) => home ?? [])]);
    const size = files.reduce((sum, file) => sum + gzipped(file), 0);
    const asSent = files.reduce((sum, file) => sum + sent(file), 0);
    console.log(
      `route ${route.padEnd(16)} ${kB(size)} gzipped in ${files.length} scripts (${kB(asSent)} as sent), budget ${kB(entry.maxGzipBytes)}`,
    );
    if (size > entry.maxGzipBytes)
      failures.push(
        `the route ${route} loads ${kB(size)} of script, more than ${kB(entry.maxGzipBytes)}`,
      );
    for (const name of entry.without ?? [])
      for (const file of files)
        if (path.basename(file).startsWith(`${name}-`))
          failures.push(`the route ${route} loads ${file}: ${name} is not for this route`);
    if (!entry.fromThePage) return;
    const asked = requested(html);
    for (const file of files)
      if (!asked.has(file))
        failures.push(
          `the route ${route} loads ${file}, which index.html does not ask for: it would wait for the chunk that imports it`,
        );
  }

  return {
    routes(initial, html, failures) {
      if (!budget.routes) return;
      if (!report) {
        failures.push(
          'the routes have budgets, and there is no bundle-report.json to find their chunks',
        );
        return;
      }
      for (const [route, entry] of Object.entries(budget.routes))
        measured(route, entry, initial, html, failures);
    },
  };
}
