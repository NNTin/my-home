import { STRIDE, type Mesh } from './mesh';
import { linkProgram } from './readback';

const VERTEX = `#version 300 es
uniform mat4 viewProjection;
in vec3 position;
in vec3 colour;
out vec3 tint;
void main() {
  tint = colour;
  gl_Position = viewProjection * vec4(position, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision mediump float;
in vec3 tint;
out vec4 pixel;
void main() {
  pixel = vec4(tint, 1.0);
}`;

export const BACKDROP = [0.07, 0.08, 0.1] as const;

export interface Viewport {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function roomRenderer(gl: WebGL2RenderingContext) {
  const shaded = linkProgram(gl, VERTEX, FRAGMENT);
  const vao = gl.createVertexArray();
  const buffer = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  const position = gl.getAttribLocation(shaded, 'position');
  const colour = gl.getAttribLocation(shaded, 'colour');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 3, gl.FLOAT, false, STRIDE * 4, 0);
  gl.enableVertexAttribArray(colour);
  gl.vertexAttribPointer(colour, 3, gl.FLOAT, false, STRIDE * 4, 12);
  gl.bindVertexArray(null);
  const viewProjection = gl.getUniformLocation(shaded, 'viewProjection');

  const send = (mode: number, vertices: readonly number[]) => {
    if (vertices.length === 0) return;
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STREAM_DRAW);
    gl.drawArrays(mode, 0, vertices.length / STRIDE);
  };

  return (
    framebuffer: WebGLFramebuffer | null,
    viewport: Viewport,
    matrix: Float32Array,
    mesh: Mesh,
    overlay: readonly number[],
    clear: readonly [number, number, number, number] = [...BACKDROP, 1],
  ) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.viewport(viewport.x, viewport.y, viewport.width, viewport.height);
    gl.clearColor(clear[0], clear[1], clear[2], clear[3]);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(shaded);
    gl.uniformMatrix4fv(viewProjection, false, matrix);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    send(gl.TRIANGLES, mesh.triangles);
    send(gl.LINES, mesh.lines);
    gl.disable(gl.DEPTH_TEST);
    send(gl.LINES, overlay);
    gl.bindVertexArray(null);
  };
}
