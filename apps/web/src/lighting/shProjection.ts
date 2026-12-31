import {
  type Camera,
  HalfFloatType,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  type Object3D,
  type Texture,
  type Vector3,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';

type Axis = readonly [number, number, number];

export interface CubeFace {
  normal: Axis;
  u: Axis;
  v: Axis;
}

export const CUBE_FACES: readonly CubeFace[] = [
  { normal: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] },
  { normal: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
  { normal: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] },
  { normal: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
  { normal: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
  { normal: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] },
];

export interface ShBasis {
  scale: number;
  glsl: string;
  of(d: Vector3): number;
}

export const SH_BASIS: readonly ShBasis[] = [
  { scale: 0.282095, glsl: '1.0', of: () => 1 },
  { scale: 0.488603, glsl: 'd.y', of: (d) => d.y },
  { scale: 0.488603, glsl: 'd.z', of: (d) => d.z },
  { scale: 0.488603, glsl: 'd.x', of: (d) => d.x },
  { scale: 1.092548, glsl: 'd.x * d.y', of: (d) => d.x * d.y },
  { scale: 1.092548, glsl: 'd.y * d.z', of: (d) => d.y * d.z },
  { scale: 0.315392, glsl: '( 3.0 * d.z * d.z - 1.0 )', of: (d) => 3 * d.z * d.z - 1 },
  { scale: 1.092548, glsl: 'd.x * d.z', of: (d) => d.x * d.z },
  { scale: 0.546274, glsl: '( d.x * d.x - d.y * d.y )', of: (d) => d.x * d.x - d.y * d.y },
];

export const SH_COEFFICIENTS = SH_BASIS.length;

const vec3s = (pick: (face: CubeFace) => Axis) =>
  `vec3[ 6 ]( ${CUBE_FACES.map(
    (face) =>
      `vec3( ${pick(face)
        .map((n) => n.toFixed(1))
        .join(', ')} )`,
  ).join(', ')} )`;

export const SH_VERTEX = `
void main() {
  gl_Position = vec4( position.xy, 0.0, 1.0 );
}`;

export const shFragment = (size: number) => `
uniform samplerCube cube;
const int SIZE = ${size};
const float PI = 3.141592653589793;
const vec3 NORMAL[ 6 ] = ${vec3s((face) => face.normal)};
const vec3 U[ 6 ] = ${vec3s((face) => face.u)};
const vec3 V[ 6 ] = ${vec3s((face) => face.v)};
float basis( int k, vec3 d ) {
${SH_BASIS.map(({ scale, glsl }, k) => `  if ( k == ${k} ) return ${scale.toFixed(6)} * ${glsl};`).join('\n')}
  return 0.0;
}
void main() {
  int k = int( gl_FragCoord.x );
  vec3 sum = vec3( 0.0 );
  float total = 0.0;
  for ( int f = 0; f < 6; f ++ ) {
    for ( int j = 0; j < SIZE; j ++ ) {
      for ( int i = 0; i < SIZE; i ++ ) {
        vec2 st = ( vec2( float( i ), float( j ) ) + 0.5 ) * ( 2.0 / float( SIZE ) ) - 1.0;
        vec3 at = NORMAL[ f ] + U[ f ] * st.x + V[ f ] * st.y;
        float lengthSq = dot( at, at );
        float weight = 4.0 / ( sqrt( lengthSq ) * lengthSq );
        vec3 d = at * inversesqrt( lengthSq );
        sum += textureLod( cube, d, 0.0 ).rgb * ( basis( k, d ) * weight );
        total += weight;
      }
    }
  }
  gl_FragColor = vec4( sum * ( 4.0 * PI / total ), 1.0 );
}`;

export const shTarget = (): WebGLRenderTarget =>
  new WebGLRenderTarget(SH_COEFFICIENTS, 1, { type: HalfFloatType, depthBuffer: false });

export class ShProjection {
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly material: ShaderMaterial;
  private readonly quad: Mesh<PlaneGeometry, ShaderMaterial>;

  constructor(cube: Texture, size: number) {
    this.material = new ShaderMaterial({
      uniforms: { cube: { value: cube } },
      vertexShader: SH_VERTEX,
      fragmentShader: shFragment(size),
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new Mesh(new PlaneGeometry(2, 2), this.material);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  compilable(): { object: Object3D; camera: Camera } {
    return { object: this.scene, camera: this.camera };
  }

  project(renderer: WebGLRenderer, into: WebGLRenderTarget): void {
    const last = renderer.getRenderTarget();
    renderer.setRenderTarget(into);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(last);
  }

  dispose(): void {
    this.quad.geometry.dispose();
    this.material.dispose();
  }
}
