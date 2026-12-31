export function drawReference() {
  const gl = document.getElementById('reference').getContext('webgl2');
  const shader = (type, source) => {
    const made = gl.createShader(type);
    gl.shaderSource(made, source);
    gl.compileShader(made);
    return made;
  };
  const program = gl.createProgram();
  gl.attachShader(
    program,
    shader(
      gl.VERTEX_SHADER,
      `#version 300 es
      void main() {
        vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
        gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
      }`,
    ),
  );
  gl.attachShader(
    program,
    shader(
      gl.FRAGMENT_SHADER,
      `#version 300 es
      precision highp float;
      out vec4 colour;
      void main() {
        vec2 at = gl_FragCoord.xy / 64.0;
        float value = 0.0;
        for (int i = 0; i < 32; i++) value += sin(at.x * float(i) + value) * cos(at.y - float(i));
        colour = vec4(fract(value), 0.5, 0.5, 1.0);
      }`,
    ),
  );
  gl.linkProgram(program);
  gl.useProgram(program);
  const pixel = new Uint8Array(4);
  const frames = [];
  for (let frame = 0; frame < 12; frame++) {
    const from = performance.now();
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    frames.push(performance.now() - from);
  }
  return frames.slice(2);
}

export const REFERENCE_VIEWPORT = { width: 1280, height: 800 };

export async function referenceFrames(browser) {
  const context = await browser.newContext({ viewport: REFERENCE_VIEWPORT });
  try {
    const page = await context.newPage();
    await page.setContent(
      `<canvas id="reference" width="${REFERENCE_VIEWPORT.width}" height="${REFERENCE_VIEWPORT.height}"></canvas>`,
    );
    return await page.evaluate(drawReference);
  } finally {
    await context.close();
  }
}
