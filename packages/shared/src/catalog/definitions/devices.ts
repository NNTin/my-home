import { inFront } from '../spots';
import { defineType } from '../types';
import { PIECE_MODEL_SIZES } from '../piece-models';
import { EMEET_PIXY_CAMERA as PIXY_CAMERA } from '../camera';
import { angle, choice, color, factor, fixedLength, length } from './specs';

export const screen = defineType({
  id: 'furniture.screen',
  kind: 'furniture',
  family: 'furniture',
  name: 'Screen',
  category: 'Living room',
  placement: 'floor',
  mounting: 'floor',
  elevation: 0.75,
  params: {
    color: color('#1b1c1e'),
    width: length(0.61, 0.4, 2.2),
    height: length(0.5, 0.3, 1.6),
    depth: length(0.2, 0.1, 0.45),
    support: choice(['stand', 'feet', 'bracket']),
    screenColor: color('#0b0c10', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
});

export const pcTower = defineType({
  id: 'furniture.pc-tower',
  kind: 'furniture',
  family: 'furniture',
  name: 'PC tower',
  category: 'Work room',
  placement: 'floor',
  mounting: 'floor',
  elevation: 0.75,
  params: {
    color: color('#17181a'),
    width: length(0.22, 0.15, 0.3),
    height: length(0.47, 0.3, 0.65),
    depth: length(0.45, 0.3, 0.6),
    glassSide: choice(['left', 'right', 'none']),
    fanColor: color('#35b1f0', 'design'),
    glassColor: color('#1c2a3a', 'design'),
  },
  snapping: { wall: 'none' },
  footprint: 'rectangle',
});

export const printer3d = defineType({
  id: 'furniture.printer-3d',
  kind: 'furniture',
  family: 'furniture',
  name: '3D printer',
  category: 'Work room',
  placement: 'floor',
  mounting: 'floor',
  elevation: 0.63,
  params: {
    color: color('#1d1e20'),
    width: length(0.42, 0.3, 0.6),
    height: length(0.65, 0.4, 0.9),
    depth: length(0.42, 0.3, 0.6),
    spools: choice(['right', 'left', 'none']),
    glassColor: color('#16202b', 'design'),
    spoolColor: color('#e8e5dc', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  spots: inFront('stand', 'operate'),
  allowance: { sides: 0.07 },
});

export const monitorRiser = defineType({
  id: 'furniture.monitor-riser',
  kind: 'furniture',
  family: 'furniture',
  name: 'Monitor riser',
  category: 'Work room',
  placement: 'floor',
  mounting: 'floor',
  elevation: 0.75,
  params: {
    color: color('#54443a'),
    width: length(0.7, 0.3, 1.4),
    height: length(0.09, 0.05, 0.2),
    depth: length(0.24, 0.15, 0.4),
    legColor: color('#1b1c1e', 'design'),
  },
  snapping: { wall: 'none' },
  footprint: 'rectangle',
});

const PIXY = PIECE_MODEL_SIZES['electric.emeet-pixy'];

export const emeetPixy = defineType({
  id: 'electric.emeet-pixy',
  kind: 'furniture',
  family: 'electric',
  name: 'EMEET PIXY webcam',
  category: 'Work room',
  placement: 'floor',
  mounting: 'floor',
  elevation: 0.75,
  params: {
    color: color('#2e3033', 'design'),
    width: fixedLength(PIXY.width),
    height: fixedLength(PIXY.height),
    depth: fixedLength(PIXY.depth),
    homePan: angle(0, ...PIXY_CAMERA.pan),
    homeTilt: angle(0, ...PIXY_CAMERA.tilt),
    homeZoom: factor(1, ...PIXY_CAMERA.zoom),
  },
  model: 'electric.emeet-pixy',
  camera: PIXY_CAMERA,
  snapping: { wall: 'none' },
  footprint: 'rectangle',
});

export const speaker = defineType({
  id: 'electric.speaker',
  kind: 'furniture',
  family: 'electric',
  name: 'Speaker',
  category: 'Living room',
  placement: 'floor',
  mounting: 'floor',
  elevation: 0.75,
  params: {
    style: choice(['subwoofer', 'satellite']),
    color: color('#1c1d1f'),
    width: length(0.21, 0.05, 0.5),
    height: length(0.35, 0.15, 1.2),
    depth: length(0.3, 0.05, 0.5),
  },
  snapping: { wall: 'none' },
  footprint: 'rectangle',
  sharesSpaceWith: [{ with: 'furniture.screen' }],
});

export const devices = [screen, pcTower, printer3d, monitorRiser, emeetPixy, speaker];
