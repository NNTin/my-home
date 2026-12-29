export type ViewsTab = 'view' | 'rendering' | 'lighting' | 'environment' | 'advanced';

export interface Control {
  id: string;
  tab: ViewsTab;
  label: string;
  image: boolean;
}

const tab =
  (name: ViewsTab) =>
  (id: string, label: string, image = false): Control => ({ id, tab: name, label, image });

const view = tab('view');
const rendering = tab('rendering');
const lighting = tab('lighting');
const environment = tab('environment');
const advanced = tab('advanced');

export const CONTROLS: readonly Control[] = [
  view('roomNames', 'Room names'),
  view('compassLetters', 'Compass letters'),
  view('planColours', 'Plan colours', true),
  view('ceilingLights', 'Ceiling lights', true),
  view('view', 'View'),
  view('sectionLook', 'Looking'),
  view('cutAt', 'Cut at'),
  view('eyeRoom', 'Room'),
  view('saveImage', 'Save image'),
  view('render', 'Render'),
  view('hiddenLevels', 'Hide a level'),
  view('hiddenApartments', 'Apartments'),
  view('hiddenOutdoor', 'Outdoor'),
  rendering('preset', 'Preset', true),
  rendering('gpu', 'Graphics card'),
  rendering('quality', 'Quality', true),
  rendering('pixelRatio', 'Resolution'),
  rendering('renderScale', 'Render scale', true),
  rendering('antialiasing', 'Anti-aliasing', true),
  rendering('toneMapping', 'Tone mapping', true),
  rendering('exposure', 'Exposure', true),
  rendering('whiteBalance', 'White balance', true),
  rendering('contrast', 'Contrast', true),
  rendering('dither', 'Dithering'),
  rendering('renderSamples', 'Samples a pixel'),
  rendering('renderBounces', 'Bounces'),
  rendering('denoiser', 'Denoiser'),
  rendering('renderWidth', 'Largest width'),
  lighting('lampLight', 'Lamp light'),
  lighting('nightAmbient', 'Night ambient'),
  lighting('dynamicLighting', 'Dynamic lighting'),
  lighting('lamps', 'Lamps lit at once', true),
  lighting('environmentLight', 'Environment light', true),
  lighting('reflections', 'Reflections', true),
  lighting('indirectLight', 'Indirect light', true),
  lighting('ambientOcclusion', 'Ambient occlusion', true),
  lighting('tufts', 'Grass tufts', true),
  lighting('bloom', 'Bloom', true),
  lighting('surfaceNoise', 'Surface variation', true),
  lighting('shadows', 'Shadows', true),
  lighting('sunShadowMap', 'Shadow quality', true),
  lighting('softShadows', 'Soft shadows', true),
  lighting('contactHardening', 'Contact-hardening shadows', true),
  lighting('shadowLamps', 'Lamps with shadows', true),
  environment('backdrop', 'Backdrop', true),
  environment('sun', 'Sun'),
  environment('lapse', 'Time lapse speed'),
  environment('sunMinute', 'Fixed time', true),
  advanced('stepDown', 'Automatic step-down'),
  advanced('perfReadout', 'Performance readout'),
  advanced('effects', 'Effects'),
  advanced('motion', 'Reduced motion'),
  advanced('handDelegate', 'Hand tracking runs on'),
  advanced('diagnostics', 'Send AR diagnostics'),
  advanced('diagnosticsFrames', 'Include camera frames'),
  advanced('reset', 'Reset to defaults'),
];

export const controlById = (id: string): Control | undefined => CONTROLS.find((c) => c.id === id);
