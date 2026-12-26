import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { brotliDecompressSync } from 'node:zlib';

const fromThePage = (html, file) =>
  new RegExp(
    `<(?:script[^>]+type="module"[^>]+src|link[^>]+rel="modulepreload"[^>]+href)="/${file.replaceAll('.', '\\.')}"`,
  ).test(html);

const isPackage = (id) => id.split('/').includes('node_modules') || id.includes('\0');

export function initialChecks({ dist, reportFile, budget, gzipped, raw, staticImports, kB }) {
  const modulesOf = (files) =>
    existsSync(reportFile)
      ? JSON.parse(readFileSync(reportFile, 'utf8'))
          .filter((chunk) => files.includes(chunk.file))
          .flatMap((chunk) => Object.keys(chunk.modules))
      : undefined;

  const ofPackages = (file) =>
    Object.entries(budget.initial).some(
      ([name, entry]) => entry.packagesOnly && path.basename(file).startsWith(`${name}-`),
    );

  function packagesOnly(name, files, failures) {
    for (const file of files)
      for (const other of staticImports(file))
        if (!ofPackages(other))
          failures.push(
            `the initial chunk ${file} imports ${other}: its file name would change with that chunk`,
          );
    const modules = modulesOf(files);
    if (!modules)
      failures.push(
        `the initial chunk ${name} holds packages only, and there is no bundle-report.json to check it`,
      );
    for (const id of modules ?? [])
      if (!isPackage(id))
        failures.push(
          `the initial chunk ${name} holds ${id}, which is no package: its file name would change with the app`,
        );
  }

  function measured(name, entry, chunks, failures) {
    const files = chunks.filter((file) => path.basename(file).startsWith(`${name}-`));
    if (files.length === 0) {
      failures.push(`the initial chunk ${name} is missing: is its code in another chunk?`);
      return files;
    }
    const size = files.reduce((sum, file) => sum + gzipped(file), 0);
    console.log(
      `${name.padEnd(13)} ${kB(size)} gzipped, an initial chunk (${files.join(', ')}), budget ${kB(entry.maxGzipBytes)}`,
    );
    if (size > entry.maxGzipBytes)
      failures.push(
        `the initial chunk ${name} is ${kB(size)}, more than ${kB(entry.maxGzipBytes)}`,
      );
    if (entry.packagesOnly) packagesOnly(name, files, failures);
    return files;
  }

  return {
    chunks(chunks, html, failures) {
      if (!budget.initial) return;
      const named = new Set(
        Object.entries(budget.initial).flatMap(([name, entry]) =>
          measured(name, entry, chunks, failures),
        ),
      );
      for (const file of chunks) {
        if (!named.has(file))
          failures.push(
            `the initial chunk ${file} has no budget: add it to initial in the budget file`,
          );
        if (!fromThePage(html, file))
          failures.push(
            `the initial chunk ${file} is not requested from index.html: it would wait for the chunk that imports it`,
          );
      }
    },
    precompressed(assets, failures) {
      if (!budget.precompressed) return;
      for (const file of assets.filter((name) => /\.(?:js|css)$/.test(name))) {
        const br = path.join(dist, `${file}.br`);
        if (!existsSync(br)) failures.push(`${file} has no .br file beside it`);
        else if (
          !brotliDecompressSync(readFileSync(br)).equals(readFileSync(path.join(dist, file)))
        )
          failures.push(`${file}.br does not hold the bytes of ${file}`);
      }
    },
    firstLoad(parts) {
      if (!budget.precompressed) return;
      const sent = Object.entries(parts).reduce(
        (sum, [file, bytes]) =>
          sum + (existsSync(path.join(dist, `${file}.br`)) ? raw(`${file}.br`) : bytes),
        0,
      );
      console.log(
        `first load    ${kB(sent)} as nginx sends it to a browser that accepts brotli (assets as their .br, index.html gzipped)`,
      );
    },
  };
}
