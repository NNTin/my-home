import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ASSETS, gltfIO, readManifest, RECIPES } from './build.mjs';
import { sha256 } from './lib/bake.mjs';
import { addFarNode, encodeAsBuilt } from './lib/far.mjs';
import { limitIssues, limitsFor } from './lib/limits.mjs';
import { posedVertices } from './preview.mjs';

export async function farModel(recipe, bytes, row) {
  const io = await gltfIO();
  const document = await io.readBinary(new Uint8Array(bytes));
  encodeAsBuilt(document);
  const poses = { ...row.poses };
  for (const pose of recipe.poses) {
    if (!pose.far) continue;
    const node = document
      .getRoot()
      .listNodes()
      .find((candidate) => candidate.getName() === `pose_${pose.name}`);
    if (!node) throw new Error(`${recipe.id} has no pose ${pose.name}`);
    const { positions } = posedVertices(document, pose.name, undefined, 0);
    poses[pose.name] = {
      ...poses[pose.name],
      far: addFarNode(document, node, positions, pose.far),
    };
  }
  const glb = await io.writeBinary(document);
  const next = { ...row, poses, bytes: glb.length, sha256: sha256(glb) };
  const issues = limitIssues(next, limitsFor(recipe.id));
  if (issues.length) throw new Error(`${recipe.id} is over its limits:\n- ${issues.join('\n- ')}`);
  return { glb, row: next };
}

async function main([id]) {
  if (!id) {
    console.error('usage: node tools/models/far.mjs <recipe>');
    process.exit(2);
  }
  const recipe = JSON.parse(readFileSync(path.join(RECIPES, `${id}.json`), 'utf8'));
  const manifest = readManifest();
  const bytes = readFileSync(path.join(ASSETS, recipe.file));
  const { glb, row } = await farModel(recipe, bytes, manifest[recipe.id]);
  writeFileSync(path.join(ASSETS, recipe.file), glb);
  manifest[recipe.id] = row;
  writeFileSync(path.join(ASSETS, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`${recipe.id}: ${row.bytes} bytes`, row.poses);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
