import { readdirSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { HomeModel } from '../src/model/home-model';
import '../src/catalog/all-types';
import { describeIssues, formatIssues } from '../src/model/issues';
import { HomeSeed, seedGeometryIssues, seedIssues } from '../src/model/home-seed';
import { describeGeometryIssue } from '../src/model/placement-check';

const HOW =
  'Move the placement through the seed workflow (place on staging, seed.sh staging export, a pull request); ' +
  'the rules are in packages/shared/src/model/placement-check.ts and docs/furniture.md § The geometry check. ' +
  'A pair of types that may overlap is declared with sharesSpaceWith on the catalogue type, never by placement id.';

const { values } = parseArgs({
  options: { seed: { type: 'string' }, home: { type: 'string' } },
  allowPositionals: true,
});
const folder = new URL('../../../data/homes/', import.meta.url);

const pairs =
  values.seed !== undefined && values.home !== undefined
    ? [{ seed: values.seed, home: values.home }]
    : readdirSync(folder)
        .filter((name) => name.endsWith('.seed.json'))
        .map((name) => ({
          seed: new URL(name, folder).pathname,
          home: new URL(name.replace(/\.seed\.json$/, '.json'), folder).pathname,
        }));

let failed = false;
for (const { seed: seedFile, home: homeFile } of pairs) {
  const fail = (lines: string) => {
    failed = true;
    console.error(`${seedFile}:\n${lines}`);
  };
  const model = HomeModel.parse(JSON.parse(readFileSync(homeFile, 'utf8')));
  const parsed = HomeSeed.safeParse(JSON.parse(readFileSync(seedFile, 'utf8')));
  if (!parsed.success) {
    fail(describeIssues(formatIssues(parsed.error)));
    continue;
  }
  const references = seedIssues(parsed.data, model);
  if (references.length > 0) fail(describeIssues(references));
  const geometry = seedGeometryIssues(parsed.data, model);
  const errors = geometry.filter((i) => i.severity === 'error');
  for (const warning of geometry.filter((i) => i.severity === 'warning')) {
    console.error(`${seedFile}: warning: ${describeGeometryIssue(warning)}`);
  }
  if (errors.length > 0) fail(errors.map((i) => `  ${describeGeometryIssue(i)}`).join('\n'));
}
if (failed) {
  console.error(`\n${HOW}`);
  process.exit(1);
}
