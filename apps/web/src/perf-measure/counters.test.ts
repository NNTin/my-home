import { Group, Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import { PERF_GROUP, perfGroupOf, probeProgram, PROBE_PROGRAM } from '../scene/perfGroups';
import { countShadows, type CountedRenderer } from './counters';

interface StubLight {
  faces: number;
  shadow: { autoUpdate: boolean; needsUpdate: boolean };
}

const CALLS_PER_FACE = 40;
const TRIANGLES_PER_FACE = 1000;

function stubRenderer() {
  const render = { calls: 0, triangles: 0 };
  const draw = (calls: number, triangles: number) => {
    render.calls += calls;
    render.triangles += triangles;
  };
  const gl = {
    info: {
      render,
      reset() {
        render.calls = 0;
        render.triangles = 0;
      },
    },
    shadowMap: {
      enabled: true,
      autoUpdate: false,
      needsUpdate: true,
      render(lights: StubLight[]) {
        if (!gl.shadowMap.autoUpdate && !gl.shadowMap.needsUpdate) return;
        for (const light of lights) {
          if (!light.shadow.autoUpdate && !light.shadow.needsUpdate) continue;
          draw(light.faces * CALLS_PER_FACE, light.faces * TRIANGLES_PER_FACE);
          light.shadow.needsUpdate = false;
        }
      },
    },
  };
  const lamp: StubLight = { faces: 6, shadow: { autoUpdate: false, needsUpdate: false } };
  const sun: StubLight = { faces: 1, shadow: { autoUpdate: false, needsUpdate: false } };
  const frame = (viewCalls = 100, viewTriangles = 50_000) => {
    gl.info.reset();
    gl.shadowMap.render([sun, lamp]);
    draw(viewCalls, viewTriangles);
  };
  return {
    gl,
    lamp,
    sun,
    frame,
    total: () => ({ drawCalls: render.calls, triangles: render.triangles }),
  };
}

describe('the shadow counter of the measure page', () => {
  it("reports a frame's shadow map apart from the view's calls", () => {
    const stub = stubRenderer();
    const counter = countShadows(stub.gl as CountedRenderer<StubLight>);
    counter.start();
    stub.lamp.shadow.needsUpdate = true;
    stub.frame();
    expect(stub.total()).toEqual({ drawCalls: 340, triangles: 56_000 });
    expect(counter.frame()).toEqual({ calls: 240, triangles: 6000 });
    expect(counter.view(stub.total())).toEqual({ drawCalls: 100, triangles: 50_000 });
    stub.frame();
    expect(counter.view(stub.total())).toEqual({ drawCalls: 100, triangles: 50_000 });
    expect(counter.stop()).toEqual({
      drawCalls: 240,
      triangles: 6000,
      maps: 1,
      mostDrawCalls: 240,
      mostTriangles: 6000,
    });
  });

  it('sums a run, counts a point light and the sun as one map each, and the largest frame', () => {
    const stub = stubRenderer();
    const counter = countShadows(stub.gl as CountedRenderer<StubLight>);
    counter.start();
    stub.sun.shadow.needsUpdate = true;
    stub.frame();
    stub.frame();
    stub.sun.shadow.needsUpdate = true;
    stub.lamp.shadow.needsUpdate = true;
    stub.frame();
    expect(counter.stop()).toEqual({
      drawCalls: 2 * 40 + 240,
      triangles: 2 * 1000 + 6000,
      maps: 3,
      mostDrawCalls: 280,
      mostTriangles: 7000,
    });
  });

  it('reports 0 for a run without a redraw, and nothing drawn before the run', () => {
    const stub = stubRenderer();
    const counter = countShadows(stub.gl as CountedRenderer<StubLight>);
    stub.lamp.shadow.needsUpdate = true;
    stub.frame();
    counter.start();
    stub.frame();
    stub.frame();
    expect(counter.stop()).toEqual({
      drawCalls: 0,
      triangles: 0,
      maps: 0,
      mostDrawCalls: 0,
      mostTriangles: 0,
    });
    expect(counter.view(stub.total())).toEqual(stub.total());
  });

  it('counts no map while the shadow map skips its update', () => {
    const stub = stubRenderer();
    const counter = countShadows(stub.gl as CountedRenderer<StubLight>);
    counter.start();
    stub.gl.shadowMap.needsUpdate = false;
    stub.lamp.shadow.needsUpdate = true;
    stub.frame();
    expect(counter.stop()).toMatchObject({ drawCalls: 0, maps: 0 });
  });

  it('gives the renderer its own shadow map and reset back when it detaches', () => {
    const stub = stubRenderer();
    const { render } = stub.gl.shadowMap;
    const { reset } = stub.gl.info;
    const counter = countShadows(stub.gl as CountedRenderer<StubLight>);
    expect(stub.gl.shadowMap.render).not.toBe(render);
    counter.detach();
    expect(stub.gl.shadowMap.render).toBe(render);
    expect(stub.gl.info.reset).toBe(reset);
  });
});

describe('the groups of the triangles', () => {
  it('takes the nearest tagged ancestor, and other without one', () => {
    const furniture = new Group();
    furniture.userData = PERF_GROUP.furniture;
    const piece = new Group();
    const mesh = new Mesh();
    furniture.add(piece);
    piece.add(mesh);
    expect(perfGroupOf(mesh)).toBe('furniture');
    const tufts = new Mesh();
    tufts.userData = { ...PERF_GROUP.tufts };
    piece.add(tufts);
    expect(perfGroupOf(tufts)).toBe('tufts');
    expect(perfGroupOf(new Mesh())).toBe('other');
  });

  it("knows the probe's own programs by their name", () => {
    expect(probeProgram({ name: PROBE_PROGRAM })).toBe(true);
    expect(probeProgram({ name: 'tufts' })).toBe(false);
  });
});
