export interface SakugaApi {
  paused: boolean;
  calm: boolean;
  pace: number;
  readonly stats: {
    frames: number;
    ms: number;
    awake: number;
    running: boolean;
    paints: number;
    pixels: number;
    full: number;
    held: number;
    unpaced: number;
  };
  readonly front: {
    canvas: HTMLCanvasElement | null;
    x: number;
    y: number;
    w: number;
    h: number;
    scale: number;
  };
  readonly Base: CustomElementConstructor;
  advance(dt: number): void;
  burst(x: number, y: number, options?: object): void;
  puff(x: number, y: number, options?: object): void;
  sfx(name: string, x: number, y: number, options?: object): void;
  icon?(name: string): string;
}

export const sakuga = () => (window as Window & { SakugaFX?: SakugaApi }).SakugaFX;
