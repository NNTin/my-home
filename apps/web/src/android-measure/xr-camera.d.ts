export {};

declare global {
  interface XRCamera {
    readonly width: number;
    readonly height: number;
  }

  interface XRView {
    readonly camera?: XRCamera | null;
  }

  interface XRWebGLBinding {
    getCameraImage(camera: XRCamera): WebGLTexture | null;
  }
}
