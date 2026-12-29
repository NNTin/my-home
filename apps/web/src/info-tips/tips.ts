import { PRESETS } from '@my-home/shared';
import {
  PRESET_LABEL,
  PRESET_OPTIONS,
  PRESET_VALUES,
  type PresetOption,
} from '../graphics/presets';

export const TIPS: Readonly<Record<string, string>> = {
  roomNames: 'Labels the rooms of the level you look into. Costs nothing.',
  compassLetters: 'N, E, S and W around the house, so you know which way you look. Costs nothing.',
  planColours:
    'Each room’s floor in a colour of its own, as on a plan, instead of its finish. Costs nothing.',
  ceilingLights:
    'Draws the downlights in the ceilings. Off, their bodies are left out so they hide nothing, but their light stays. Costs almost nothing.',
  view: 'Free lets you move the camera as you like. Cutaway looks down into one floor with the floors above it taken off; Section cuts the house open; Eye level stands you in a room.',
  sectionLook:
    'The side the section is seen from; the cut stays the same share of the way through.',
  cutAt: 'How far into the house the section cuts, from its near side, in metres.',
  eyeRoom: 'The room you stand in at eye level.',
  saveImage:
    'Downloads the view as a PNG, drawn once in the best quality at twice the size, without markers.',
  render:
    'Makes a path-traced still of the view, the one picture with light bouncing between surfaces. It takes a while and keeps the graphics card busy.',
  hiddenLevels: 'Hides whole floors, so you can look into the one below.',
  hiddenApartments: 'Hides the apartments you uncheck, with their walls, furniture and fittings.',
  hiddenOutdoor: 'Hides the garden, the patio and other outdoor areas, and the terrain.',
  preset:
    'Sets every option below at once, from Performance (fastest) to Cinematic (slowest, best looking). An option you change afterwards makes it Custom.',
  gpu: 'Which graphics card the browser should draw on, on a computer with two. A hint only; it applies after a reload.',
  quality:
    'Fast draws every frame quickly. Beautiful adds soft light, shadows and reflections once the view is still. Auto draws fast while you move and beautiful at rest.',
  pixelRatio:
    'How many pixels the view draws per screen point. More is sharper and costs the graphics card in proportion.',
  renderScale:
    'Draws the view at a share of its size and stretches it. 50 % costs about a quarter of the pixels and looks soft.',
  antialiasing:
    'Smooths the stair steps along edges. Best: FXAA while moving, 4 samples at rest. Super: also 16 frames averaged at rest, the most costly. FXAA alone is cheap; Off is fastest.',
  toneMapping:
    'How the brightness of the light is fitted to the screen: Neutral, AgX or ACES, the last two drawing mid grey as Neutral does. Costs nothing.',
  exposure: 'Makes the whole picture brighter or darker, like a camera. Costs nothing.',
  whiteBalance:
    'Shifts the colours warmer or cooler, as a camera does for the light it is in. Costs nothing.',
  contrast: 'Darkens the darks and brightens the lights a little. Costs nothing.',
  dither:
    'A fine fixed pattern over the picture, so dark gradients on the walls show no bands. Costs nothing.',
  renderSamples:
    'How many paths a Render traces for each pixel. More is less noisy and takes longer, in proportion.',
  renderBounces:
    'How often light may bounce in a Render. More lights corners better and takes longer.',
  denoiser:
    'Cleans the noise out of a Render at the end. Off keeps every grain; the weights trade speed for detail.',
  renderWidth: 'The largest width of a Render, in pixels. Wider takes longer.',
  lampLight:
    'How the lamps light the rooms: Dynamic lights the lamps nearest the view; Baked lights every room by all its lamps, worked out once at load, the same wherever you stand, with pools on the floors and dark ceilings over downlights. Baked is the cheaper on every pixel.',
  nightAmbient:
    'With baked lamp light: a soft light inside the rooms that does not follow the time of day, so every room stays readable at night. Subtle is dimmer; a room whose lamps are off gets half of it. Costs nothing.',
  dynamicLighting:
    'The lamps nearest the view light it, chosen again as the camera moves. Off, they are chosen once for each view.',
  lamps:
    'How many lamps shine at once. Each lit lamp is work on every pixel; more lamps than the view started with take effect after a reload.',
  environmentLight:
    'The studio’s soft light on every surface. Off, only the sun and the lamps light the home.',
  reflections:
    'What glossy surfaces, glass and metal mirror at eye level: Room, fitted is the room’s own light fitted to its walls; Room is the same unfitted; Studio is the cheapest. A room’s capture draws the scene six times.',
  indirectLight:
    'The light bounced into a room at eye level: Room measures each room’s own light, sun and lamps included; Studio is an even fill and the cheapest.',
  ambientOcclusion:
    'Darkens corners and where things meet, as real light does. Costs time on each beautiful frame; Ultra the most.',
  tufts: 'Tufts of grass on the lawns, in beautiful frames.',
  bloom: 'A faint glow around lit lamps and the brightest highlights, in beautiful frames.',
  surfaceNoise:
    'Floors and walls a little glossier or duller from place to place, so they look less flat.',
  shadows: 'The sun and the lamps cast shadows. Off is much faster and the house looks flat.',
  sunShadowMap: 'How sharp the sun’s shadows are. Each step up takes four times the memory.',
  softShadows: 'The sun’s shadow has soft edges, in beautiful frames.',
  contactHardening:
    'With soft shadows: the sun’s shadow is sharp where it meets what casts it and softer farther away, in beautiful frames. About 1 to 2 ms a frame.',
  shadowLamps:
    'How many of the lit lamps cast shadows of their own. Each one draws a shadow map; more than the view started with take effect after a reload. With baked lamp light, the lamps nearest the view add their shadows to the baked light.',
  backdrop:
    'What is behind the house: the sky, or a light or dark studio. The view’s own is the sky in the free view and a light studio in the others.',
  sun: 'Real time follows the clock; Fixed time stays at the time you set; Time lapse runs the day fast.',
  lapse: 'How many times faster than real time the time lapse runs.',
  sunMinute: 'The time of day of the sun and the light, when the sun stays at a fixed time.',
  stepDown:
    'On a slow device, the view draws simpler frames by itself while you move, so it keeps up.',
  perfReadout: 'Shows frame times and what is drawn, in a corner of the view.',
  effects:
    'The drawn reactions of the buttons and switches: puffs, lines and words. Off, they work the same.',
  motion:
    'Always calm: the effects stay calm and the camera stops when the finger lifts, whatever the system asks.',
  handDelegate:
    'Whether hand tracking runs on the graphics card or the processor. The processor is slower and saves the graphics card for the view.',
  diagnostics:
    'At the end of each Automatic walk and Locate run, the phone sends its timings and poses to this site.',
  diagnosticsFrames:
    'Also sends the camera picture, 10 frames a second. Off, no picture leaves the phone.',
  reset: 'Sets every option of these tabs back to this device’s default.',
};

const CHOICE: Partial<Record<PresetOption, Readonly<Record<string, string>>>> = {
  quality: { fast: 'Fast', auto: 'Auto', beautiful: 'Beautiful' },
  pixelRatio: { '1': '1×', '1.5': '1.5×', '2': '2×', screen: 'the screen’s' },
  antialiasing: { supersampled: 'Super', best: 'Best', fxaa: 'FXAA', off: 'Off' },
  sunShadowMap: { '1024': 'Low', '2048': 'Medium', '4096': 'High' },
  reflections: { box: 'Room, fitted', room: 'Room', studio: 'Studio' },
  indirectLight: { room: 'Room', studio: 'Studio' },
  lampLight: { dynamic: 'Dynamic', baked: 'Baked' },
  lamps: { '0': 'None' },
  shadowLamps: { '0': 'None' },
};

const choiceText = (option: PresetOption, value: unknown): string => {
  if (typeof value === 'boolean') return value ? 'on' : 'off';
  const text = String(value);
  return CHOICE[option]?.[text] ?? text.charAt(0).toUpperCase() + text.slice(1);
};

const isPresetOption = (id: string): id is PresetOption =>
  PRESET_OPTIONS.some((option) => option === id);

export function presetLine(id: string): string | undefined {
  if (!isPresetOption(id)) return undefined;
  const values = PRESETS.map(
    (preset) => `${PRESET_LABEL[preset]} ${choiceText(id, PRESET_VALUES[preset][id])}`,
  );
  return `Presets: ${values.join(', ')}.`;
}

export function tipText(id: string): string {
  const text = TIPS[id];
  if (text === undefined) throw new Error(`no info tip for ${id}`);
  const line = presetLine(id);
  return line ? `${text} ${line}` : text;
}
