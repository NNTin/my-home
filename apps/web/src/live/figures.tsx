import type { ReactNode } from 'react';
import {
  Color,
  Float32BufferAttribute,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type BufferGeometry,
  type Group,
} from 'three';
import type { LiveDevice, LiveEntity } from '@my-home/shared/live';
import {
  BODY_HEIGHT,
  BODY_RADIUS,
  figureKind,
  FOOTPRINT,
  footprints,
  PHONE,
  phoneTransforms,
  VIEW_HALF_ANGLE,
  VIEW_LENGTH,
  type FigureKind,
} from '../live-feed/figures';

export type MarkerMaterials = {
  readonly ring: MeshBasicMaterial;
  readonly body: MeshStandardMaterial;
  readonly cone: MeshStandardMaterial;
  readonly beam: MeshBasicMaterial;
};

export const markerMaterials = (): MarkerMaterials => ({
  ring: new MeshBasicMaterial({ vertexColors: true }),
  body: new MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.85 }),
  cone: new MeshStandardMaterial({ vertexColors: true }),
  beam: new MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
  }),
});

const PALE = new Color('#c9ccd1');
const PALE_SHARE = 0.65;

export const tint = (colour: string, pale: boolean) => (geometry: BufferGeometry) => {
  const { r, g, b } = pale ? new Color(colour).lerp(PALE, PALE_SHARE) : new Color(colour);
  const count = geometry.getAttribute('position').count;
  const rgb = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) rgb.set([r, g, b], i * 3);
  geometry.setAttribute('color', new Float32BufferAttribute(rgb, 3));
};

interface BodyProps {
  colour: string;
  facing: boolean;
  pale: boolean;
  materials: MarkerMaterials;
  phone: (node: Group | null) => void;
}

function Body({ colour, pale, materials, at = 0 }: BodyProps & { at?: number }) {
  const body = BODY_HEIGHT - 2 * BODY_RADIUS;
  return (
    <mesh position={[0, BODY_RADIUS + body / 2, at]} material={materials.body}>
      <capsuleGeometry args={[BODY_RADIUS, body, 6, 16]} onUpdate={tint(colour, pale)} />
    </mesh>
  );
}

function Heading({ colour, pale, materials }: BodyProps) {
  return (
    <mesh
      position={[0, 1.45, -BODY_RADIUS - 0.12]}
      rotation={[-Math.PI / 2, 0, 0]}
      material={materials.cone}
    >
      <coneGeometry args={[0.1, 0.3, 12]} onUpdate={tint(colour, pale)} />
    </mesh>
  );
}

function Person(props: BodyProps) {
  return (
    <>
      <Body {...props} />
      {props.facing && <Heading {...props} />}
    </>
  );
}

function Walker(props: BodyProps) {
  const { colour, pale, materials } = props;
  return (
    <>
      <Person {...props} />
      {footprints().map(({ x, z }) => (
        <mesh
          key={x}
          position={[x, 0.035, z - BODY_RADIUS - 0.25]}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={[FOOTPRINT.width, FOOTPRINT.length, 1]}
          material={materials.ring}
        >
          <circleGeometry args={[0.5, 16]} onUpdate={tint(colour, pale)} />
        </mesh>
      ))}
    </>
  );
}

const VIEW_RADIUS = VIEW_LENGTH * Math.tan(VIEW_HALF_ANGLE);

function PhoneHolder(props: BodyProps) {
  const { colour, pale, materials, phone } = props;
  const rest = phoneTransforms();
  return (
    <>
      <Body {...props} at={rest.body.position[2]} />
      <group ref={phone} position={rest.phone.position} rotation={[0, 0, 0, 'YXZ']}>
        <mesh material={materials.cone}>
          <boxGeometry
            args={[PHONE.width, PHONE.height, PHONE.depth]}
            onUpdate={tint(colour, pale)}
          />
        </mesh>
        {props.facing && (
          <mesh
            position={[0, 0, -VIEW_LENGTH / 2]}
            rotation={[Math.PI / 2, 0, 0]}
            material={materials.beam}
          >
            <coneGeometry
              args={[VIEW_RADIUS, VIEW_LENGTH, 4, 1, true, Math.PI / 4]}
              onUpdate={tint(colour, pale)}
            />
          </mesh>
        )}
      </group>
    </>
  );
}

function Generic({ colour, facing, pale, materials }: BodyProps) {
  return (
    <>
      <mesh position={[0, 0.2, 0]} material={materials.body}>
        <cylinderGeometry args={[0.25, 0.25, 0.4, 20]} onUpdate={tint(colour, pale)} />
      </mesh>
      {facing && (
        <mesh position={[0, 0.25, -0.4]} rotation={[-Math.PI / 2, 0, 0]} material={materials.cone}>
          <coneGeometry args={[0.1, 0.25, 12]} onUpdate={tint(colour, pale)} />
        </mesh>
      )}
    </>
  );
}

const RENDERERS: Record<FigureKind, (props: BodyProps) => ReactNode> = {
  'phone-holder': PhoneHolder,
  walker: Walker,
  person: Person,
  thing: Generic,
};

export function markerBody(entity: Pick<LiveEntity, 'category' | 'source'>) {
  return RENDERERS[figureKind(entity)];
}

export function placePhone(node: Group, device: LiveDevice | undefined) {
  const { phone } = phoneTransforms(device);
  node.position.set(...phone.position);
  node.rotation.set(...phone.rotation, 'YXZ');
}
