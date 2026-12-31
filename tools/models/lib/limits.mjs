export const LIMITS = {
  bytes: 400_000,
  trianglesInPose: 5_000,
  texturePixels: 1024,
  joints: 24,
  extensions: ['EXT_meshopt_compression', 'KHR_mesh_quantization', 'EXT_texture_webp'],
};

const CHILI = { ...LIMITS, bytes: 1_000_000, trianglesInPose: 20_000, texturePixels: 2048 };

export const limitsFor = (id) => (id === 'cat.chili' ? CHILI : LIMITS);

export const ALL_ASSETS_BYTES = 3_000_000;

export const FAR_SHARE = 0.2;

export const PET_REST_CLIPS = ['sit', 'lie', 'lounge', 'groom', 'fold'];

function poseIssues(row, limits) {
  const issues = [];
  for (const [pose, { triangles, far }] of Object.entries(row.poses)) {
    if (triangles > limits.trianglesInPose)
      issues.push(`pose ${pose} has ${triangles} triangles, over ${limits.trianglesInPose}`);
    if (far && far.triangles > triangles * FAR_SHARE)
      issues.push(
        `the far mesh of ${pose} has ${far.triangles} triangles, over ${FAR_SHARE} of its pose`,
      );
  }
  return issues;
}

export function limitIssues(row, limits = LIMITS) {
  const issues = [];
  if (row.bytes > limits.bytes) issues.push(`${row.bytes} bytes, over ${limits.bytes}`);
  issues.push(...poseIssues(row, limits));
  if (row.texture && Math.max(row.texture.width, row.texture.height) > limits.texturePixels)
    issues.push(
      `a texture of ${row.texture.width} × ${row.texture.height}, over ${limits.texturePixels}`,
    );
  if (row.joints > limits.joints) issues.push(`${row.joints} joints, over ${limits.joints}`);
  for (const extension of row.extensions)
    if (!limits.extensions.includes(extension))
      issues.push(`the extension ${extension}, which the loader does not have`);
  for (const [state, { pose, clip }] of Object.entries(row.states)) {
    if (!row.poses[pose]) issues.push(`state ${state} names the pose ${pose}, which is not there`);
    if (clip !== undefined && !row.clips[clip])
      issues.push(`state ${state} names the clip ${clip}, which is not there`);
  }
  if (row.kind === 'pet')
    for (const state of ['idle', 'walk'])
      if (!row.states[state]?.clip) issues.push(`a pet without a clip for ${state}`);
  if (row.kind === 'pet')
    for (const clip of PET_REST_CLIPS)
      if (!row.clips[clip])
        issues.push(`a pet without the clip ${clip}, which its resting behaviour plays`);
  return issues;
}
