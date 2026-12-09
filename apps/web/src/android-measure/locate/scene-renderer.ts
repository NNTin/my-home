import { STRIDE, type Mesh } from '../hands/mesh';
import { linkProgram } from '../hands/readback';
import type { Viewport } from '../hands/draw';

const VERTEX = `#version 300 es
uniform mat4 viewProjection;
uniform mat4 placed;
in vec3 position;
in vec3 colour;
out vec3 tint;
void main() {
  tint = colour;
  gl_Position = viewProjection * placed * vec4(position, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision mediump float;
uniform float opacity;
in vec3 tint;
out vec4 pixel;
void main() {
  pixel = vec4(tint * opacity, opacity);
}`;

const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

export interface ScenePaint {
  framebuffer: WebGLFramebuffer | null;
  viewport: Viewport;
  viewProjection: Float32Array;
  home: { placed: Float32Array; opacity: number; solid: boolean; carried: Mesh } | null;
  lines: readonly number[];
  overlay: readonly number[];
}

export function sceneRenderer(gl: WebGL2RenderingContext, home: Mesh) {
  const program = linkProgram(gl, VERTEX, FRAGMENT);
  const position = gl.getAttribLocation(program, 'position');
  const colour = gl.getAttribLocation(program, 'colour');
  const bound = (data: readonly number[] | null) => {
    const vao = gl.createVertexArray();
    const buffer = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    if (data) gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 3, gl.FLOAT, false, STRIDE * 4, 0);
    gl.enableVertexAttribArray(colour);
    gl.vertexAttribPointer(colour, 3, gl.FLOAT, false, STRIDE * 4, 12);
    gl.bindVertexArray(null);
    return { vao, buffer };
  };
  const solid = bound(home.triangles);
  const edges = bound(home.lines);
  const stream = bound(null);
  const uniforms = {
    viewProjection: gl.getUniformLocation(program, 'viewProjection'),
    placed: gl.getUniformLocation(program, 'placed'),
    opacity: gl.getUniformLocation(program, 'opacity'),
  };
  const place = (placed: Float32Array, opacity: number) => {
    gl.uniformMatrix4fv(uniforms.placed, false, placed);
    gl.uniform1f(uniforms.opacity, opacity);
  };
  const send = (mode: number, vertices: readonly number[]) => {
    if (vertices.length === 0) return;
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STREAM_DRAW);
    gl.drawArrays(mode, 0, vertices.length / STRIDE);
  };
  const kept = (mode: number, { vao }: { vao: WebGLVertexArrayObject | null }, count: number) => {
    if (count === 0) return;
    gl.bindVertexArray(vao);
    gl.drawArrays(mode, 0, count);
  };

  return ({ framebuffer, viewport, viewProjection, home: shown, lines, overlay }: ScenePaint) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.viewport(viewport.x, viewport.y, viewport.width, viewport.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(program);
    gl.uniformMatrix4fv(uniforms.viewProjection, false, viewProjection);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (shown?.solid) {
      place(shown.placed, shown.opacity);
      kept(gl.TRIANGLES, solid, home.triangles.length / STRIDE);
      place(shown.placed, 1);
      kept(gl.LINES, edges, home.lines.length / STRIDE);
    }
    gl.bindVertexArray(stream.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, stream.buffer);
    if (shown) {
      place(shown.placed, 1);
      send(gl.TRIANGLES, shown.carried.triangles);
      send(gl.LINES, shown.carried.lines);
    }
    place(IDENTITY, 1);
    send(gl.LINES, lines);
    gl.disable(gl.DEPTH_TEST);
    send(gl.LINES, overlay);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  };
}
