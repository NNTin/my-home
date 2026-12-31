import { EXTMeshoptCompression } from '@gltf-transform/extensions';
import { MeshoptSimplifier } from 'meshoptimizer';

export const FAR_PREFIX = 'far_';

export function farIndices(primitive, metres, { share, error }) {
  const indices = Uint32Array.from(primitive.getIndices().getArray());
  const positions = Float32Array.from(metres.flat());
  const target = Math.floor((indices.length / 3) * share) * 3;
  const [simplified, relative] = MeshoptSimplifier.simplify(
    indices,
    positions,
    3,
    target,
    error,
    [],
  );
  return { indices: simplified, error: relative * MeshoptSimplifier.getScale(positions, 3) };
}

const round = (value, digits) => Math.round(value * 10 ** digits) / 10 ** digits;

export function addFarNode(document, poseNode, metres, far) {
  const name = FAR_PREFIX + poseNode.getName().replace(/^pose_/, '');
  for (const old of document.getRoot().listNodes()) {
    if (old.getName() !== name) continue;
    for (const primitive of old.getMesh()?.listPrimitives() ?? []) {
      const indices = primitive.getIndices();
      primitive.dispose();
      if (indices && indices.listParents().length <= 1) indices.dispose();
    }
    old.getMesh()?.dispose();
    old.dispose();
  }
  const near = poseNode.getMesh().listPrimitives()[0];
  const { indices, error } = farIndices(near, metres, far);
  const position = near.getAttribute('POSITION');
  const accessor = document
    .createAccessor()
    .setType('SCALAR')
    .setArray(position.getCount() > 65535 ? indices : Uint16Array.from(indices))
    .setBuffer(near.getIndices().getBuffer());
  const primitive = document
    .createPrimitive()
    .setIndices(accessor)
    .setAttribute('POSITION', position)
    .setMaterial(near.getMaterial());
  const rounded = round(error, 5);
  const node = document
    .createNode(name)
    .setTranslation(poseNode.getTranslation())
    .setRotation(poseNode.getRotation())
    .setScale(poseNode.getScale())
    .setMesh(document.createMesh(name).addPrimitive(primitive))
    .setExtras({ farError: rounded });
  for (const scene of document.getRoot().listScenes()) scene.addChild(node);
  return { triangles: indices.length / 3, error: rounded };
}

export function encodeAsBuilt(document) {
  document
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
}
