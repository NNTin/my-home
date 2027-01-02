export interface FrameReport {
  drawCalls: number;
  triangles: number;
  programs: number;
  compiles: number;
  compiled: boolean;
  lateLinks: readonly string[];
  textures: number;
  textureFiles: number;
  textureFailures: number;
  shadowLights: number;
  litLamps: number;
  lampChanges: number;
  lampOutput: number;
  lightsAtEye: number;
  sunLight: number;
  environmentLight: number;
  exposure: number;
}

export const blankFrameReport = (): FrameReport => ({
  drawCalls: 0,
  triangles: 0,
  programs: 0,
  compiles: 0,
  compiled: false,
  lateLinks: [],
  textures: 0,
  textureFiles: 0,
  textureFailures: 0,
  shadowLights: 0,
  litLamps: 0,
  lampChanges: 0,
  lampOutput: 0,
  lightsAtEye: 0,
  sunLight: 0,
  environmentLight: 0,
  exposure: 0,
});
