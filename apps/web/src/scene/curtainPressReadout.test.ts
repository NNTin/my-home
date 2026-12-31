import {
  BoxGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Plane,
  Raycaster,
  Vector3,
} from 'three';
import { describe, expect, it } from 'vitest';
import {
  cameraPose,
  firstSeen,
  hitLabel,
  missReadout,
  NEVER_REACHED,
  remember,
  settling,
  type PressTrack,
} from './curtainPressReadout';

const CUT = [new Plane(new Vector3(0, -1, 0), 0)];

function slab(name: string, y: number, finish: string) {
  const material = new MeshStandardMaterial();
  material.name = finish;
  const mesh = new Mesh(new BoxGeometry(4, 0.1, 4), material);
  mesh.name = name;
  mesh.position.set(0, y, 0);
  return mesh;
}

function house() {
  const root = new Group();
  const above = slab('slab:ground:floor', 0.05, 'tile.oak-look');
  const hidden = slab('cut:souterrain:', -0.5, 'paint.plain');
  hidden.visible = false;
  const panel = new Group();
  panel.add(slab('', -1.2, 'fabric.weave'));
  root.add(above, hidden, panel);
  root.updateMatrixWorld(true);
  const raycaster = new Raycaster(new Vector3(0.5, 2, 0.5), new Vector3(0, -1, 0));
  return { panel, hits: raycaster.intersectObject(root, true) };
}

const track = (): PressTrack => ({ frame: 50, cameraMoved: 44, panelChanged: 30, aims: [] });

describe('what a press that never reached the curtain met', () => {
  it('a camera pose: where it stands, its heading and its pitch', () => {
    const camera = new PerspectiveCamera();
    camera.position.set(1, 2, 3);
    camera.lookAt(1, 1, 2);
    expect(cameraPose(camera)).toBe('1.00,2.00,3.00 heading 0.0° pitch -45.0°');
  });

  it('the first thing drawn, past what the section cuts away and what is hidden', () => {
    const { hits, panel } = house();
    expect(hits.map((h) => h.object.name)).toEqual(['slab:ground:floor', 'cut:souterrain:', '']);
    expect(firstSeen(hits, CUT)?.object.parent).toBe(panel);
    expect(firstSeen(hits, [])?.object.name).toBe('slab:ground:floor');
  });

  it('names a mesh by its nearest named group and its finish, and merged furniture as such', () => {
    const piece = new Group();
    piece.name = 'souterrain-sofa-1';
    const mesh = slab('', 0, 'fabric.weave');
    piece.add(mesh);
    expect(hitLabel(mesh)).toBe('souterrain-sofa-1 (fabric.weave)');
    mesh.userData = { cover: false };
    expect(hitLabel(mesh)).toBe('merged furniture (fabric.weave)');
    expect(hitLabel(new Mesh())).toBe('an unnamed mesh');
  });

  it('keeps the last 240 aims it showed, with their frame and camera', () => {
    const t = track();
    for (let i = 0; i < 300; i += 1) remember(t, `aim ${i}`, 'camera');
    expect(t.aims).toHaveLength(240);
    expect(t.aims[0]?.shown).toBe('aim 60');
    expect(t.aims.at(-1)).toEqual({ shown: 'aim 299', frame: 50, camera: 'camera' });
  });

  it('tells what the ray met, the panel, the camera, the aim and what was still settling', () => {
    const { hits, panel } = house();
    const t = track();
    t.frame = 40;
    remember(t, '1,1 2,2 3,3', 'camera at the aim');
    t.frame = 50;
    const told = missReadout({
      hits,
      panel,
      closed: 0,
      pointer: [12.4, 30.6],
      camera: 'camera now',
      track: t,
      aimed: '1,1 2,2 3,3',
      current: '1,1 2,2 4,4',
      states: 'view moving',
      planes: [new Plane(new Vector3(0, -1, 0), -0.2)],
    });
    expect(told.split('; ')).toEqual([
      NEVER_REACHED,
      'first seen the panel 3.15 m away at 0.50,-1.15,0.50',
      '1 cut-away hits',
      'the ray meets the panel 3.15 m away at 0.50,-1.15,0.50',
      'panel -2.00,-1.25,-2.00 to 2.00,-1.15,2.00, 0.00 closed',
      'pressed at 12,31',
      'camera camera now, still for 6 frames',
      'panel unchanged for 20 frames',
      'aimed 10 frames ago at 1,1 2,2 3,3, camera then camera at the aim',
      'the panel moved since the aim, now 1,1 2,2 4,4',
      'view moving',
    ]);
  });

  it('an aim this page never showed, and a panel that held still', () => {
    const { hits, panel } = house();
    const told = missReadout({
      hits: hits.slice(0, 1),
      panel,
      closed: 0.5,
      pointer: [0, 0],
      camera: 'c',
      track: track(),
      aimed: '9,9 9,9 9,9',
      current: '9,9 9,9 9,9',
      states: '',
      planes: [],
    });
    expect(told).toContain('the ray misses the panel');
    expect(told).toContain('aimed at 9,9 9,9 9,9, which this page never showed');
    expect(told).toContain('the panel did not move since the aim');
  });

  it('reads the published states that tell whether the page has settled', () => {
    const root = document.createElement('div');
    root.setAttribute('data-app-view', 'moving');
    root.setAttribute('data-app-boot', 'gone');
    expect(settling(root)).toBe('boot gone, view moving, models -, nav -, curtains -, tier -');
  });
});
