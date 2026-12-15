export const READBACK_SHORT_PX = 240;

export function readbackSize(
  width: number,
  height: number,
  short = READBACK_SHORT_PX,
): { width: number; height: number } {
  const scale = Math.min(1, short / Math.min(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export function flipRows(
  pixels: Uint8Array,
  width: number,
  height: number,
): Uint8ClampedArray<ArrayBuffer> {
  const row = width * 4;
  const flipped = new Uint8ClampedArray(pixels.length);
  for (let y = 0; y < height; y++)
    flipped.set(pixels.subarray(y * row, (y + 1) * row), (height - 1 - y) * row);
  return flipped;
}

const VERTEX = `#version 300 es
in vec2 corner;
out vec2 at;
void main() {
  at = corner * 0.5 + 0.5;
  gl_Position = vec4(corner, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision mediump float;
uniform sampler2D image;
in vec2 at;
out vec4 colour;
void main() {
  colour = texture(image, at);
}`;

export function linkProgram(
  gl: WebGL2RenderingContext,
  vertex: string,
  fragment: string,
): WebGLProgram {
  const linked = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw new Error(`shader: ${gl.getShaderInfoLog(shader) ?? 'did not compile'}`);
    gl.attachShader(linked, shader);
  }
  gl.linkProgram(linked);
  if (!gl.getProgramParameter(linked, gl.LINK_STATUS))
    throw new Error(`program: ${gl.getProgramInfoLog(linked) ?? 'did not link'}`);
  return linked;
}

export function cameraReader(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
): (image: WebGLTexture) => ImageData {
  const copy = linkProgram(gl, VERTEX, FRAGMENT);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const corners = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, corners);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(copy, 'corner');
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  const target = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, target);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.bindTexture(gl.TEXTURE_2D, null);
  const owned = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, owned);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const image = gl.getUniformLocation(copy, 'image');
  const pixels = new Uint8Array(width * height * 4);
  return (camera) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, owned);
    gl.viewport(0, 0, width, height);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(copy);
    gl.bindVertexArray(vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, camera);
    gl.uniform1i(image, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindVertexArray(null);
    return new ImageData(flipRows(pixels, width, height), width, height);
  };
}

export function cameraImageReader(
  session: XRSession,
  gl: WebGL2RenderingContext,
  short = READBACK_SHORT_PX,
) {
  const binding = new XRWebGLBinding(session, gl);
  let reader: ((image: WebGLTexture) => ImageData) | null = null;
  return (camera: XRCamera): ImageData | null => {
    if (!reader) {
      const { width, height } = readbackSize(camera.width, camera.height, short);
      reader = cameraReader(gl, width, height);
    }
    const image = binding.getCameraImage(camera);
    return image ? reader(image) : null;
  };
}
