import type { HomeScene } from '../builder/buildHome';
import type { PlacementDraw } from '../builder/drawList';
import type { Visibility } from '../builder/visibility';
import type { FinishMaterials } from '../finishes/materials';
import type { Vec3 } from '../geom/types';
import type { EmitterSource } from '../lighting/lamps';
import type { LightRig } from '../lighting/rig';
import type { MountedLight } from '../scene/ceilingLights';

export interface CutPlane {
  normal: Vec3;
  constant: number;
}

export interface TraceInputs {
  scene: HomeScene;
  placements: readonly (PlacementDraw & EmitterSource & MountedLight)[];
  visibility: Visibility;
  planColours: boolean;
  ceilingLights?: boolean | undefined;
  rig: LightRig;
  eye: boolean;
  plane?: CutPlane | undefined;
  ground: boolean;
  materials: FinishMaterials;
  lightsOff?: ReadonlySet<string> | undefined;
}
