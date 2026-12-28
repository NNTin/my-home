import { ShaderChunk } from 'three';
import { describe, expect, it } from 'vitest';
import {
  CONTACT_PENUMBRA,
  CONTACT_RADII,
  CONTACT_SAMPLES,
  SUN_DIAMETER_DEGREES,
  contactChunks,
  installContactChunks,
  type ShadowChunks,
} from './contactShadow';

const THREE: ShadowChunks = {
  shadowmap_pars_fragment: ShaderChunk.shadowmap_pars_fragment,
  lights_fragment_begin: ShaderChunk.lights_fragment_begin,
};

type Defines = Readonly<Record<string, number>>;

const COMPARE: Readonly<Record<string, (a: number, b: number) => boolean>> = {
  '<': (a, b) => a < b,
  '>': (a, b) => a > b,
  '<=': (a, b) => a <= b,
  '>=': (a, b) => a >= b,
  '==': (a, b) => a === b,
  '!=': (a, b) => a !== b,
};

function evaluate(expression: string, defines: Defines): boolean {
  const tokens = expression.replace(/\/\/.*$/, '').match(/&&|\|\||[<>=!]=|[()!<>]|\w+/g) ?? [];
  let at = 0;
  const peek = () => tokens[at];
  const next = () => tokens[at++] ?? '';
  const primary = (): number => {
    const token = next();
    if (token === '(') {
      const value = or();
      next();
      return value;
    }
    if (token === '!') return primary() ? 0 : 1;
    if (token === 'defined') {
      const open = peek() === '(';
      if (open) next();
      const name = next();
      if (open) next();
      return name in defines ? 1 : 0;
    }
    return /^\d+$/.test(token) ? Number(token) : (defines[token] ?? 0);
  };
  const compare = (): number => {
    let value = primary();
    for (let op = COMPARE[peek() ?? '']; op; op = COMPARE[peek() ?? '']) {
      next();
      value = Number(op(value, primary()));
    }
    return value;
  };
  const and = (): number => {
    let value = compare();
    while (peek() === '&&') {
      next();
      value = Number(compare() && value);
    }
    return value;
  };
  const or = (): number => {
    let value = and();
    while (peek() === '||') {
      next();
      value = Number(and() || value);
    }
    return value;
  };
  return or() !== 0;
}

interface Open {
  taking: boolean;
  taken: boolean;
  outer: boolean;
}

function opened(open: Open[], value: boolean) {
  const outer = open.every((o) => o.taking);
  open.push({ taking: outer && value, taken: value, outer });
}

function branched(top: Open | undefined, value: boolean) {
  if (!top) throw new Error('a branch without #if');
  top.taking = top.outer && value;
  top.taken ||= value;
}

type Directive = (open: Open[], rest: string, defines: Defines) => void;

const DIRECTIVES: Readonly<Record<string, Directive>> = {
  if: (open, rest, defines) => opened(open, evaluate(rest, defines)),
  ifdef: (open, rest, defines) => opened(open, rest.trim() in defines),
  ifndef: (open, rest, defines) => opened(open, !(rest.trim() in defines)),
  elif: (open, rest, defines) =>
    branched(open.at(-1), !open.at(-1)?.taken && evaluate(rest, defines)),
  else: (open) => branched(open.at(-1), !open.at(-1)?.taken),
  endif: (open) => {
    if (open.pop() === undefined) throw new Error('#endif without #if');
  },
};

function active(source: string, defines: Defines): string {
  const lines: string[] = [];
  const open: Open[] = [];
  for (const line of source.split('\n')) {
    const directive = /^\s*#\s*(if|ifdef|ifndef|elif|else|endif)\b(.*)$/.exec(line);
    if (directive) DIRECTIVES[directive[1] ?? '']?.(open, directive[2] ?? '', defines);
    else if (open.every((o) => o.taking) && line.trim() !== '') lines.push(line);
  }
  if (open.length > 0) throw new Error(`${open.length} #if without #endif`);
  return lines.join('\n');
}

const LIGHTS: Defines = {
  USE_SHADOWMAP: 1,
  NUM_DIR_LIGHTS: 1,
  NUM_DIR_LIGHT_SHADOWS: 1,
  NUM_POINT_LIGHTS: 4,
  NUM_POINT_LIGHT_SHADOWS: 4,
  NUM_SPOT_LIGHTS: 1,
  NUM_SPOT_LIGHT_SHADOWS: 1,
  NUM_SPOT_LIGHT_COORDS: 1,
  RE_Direct: 1,
  UNROLLED_LOOP_INDEX: 0,
};
const PCF = { ...LIGHTS, SHADOWMAP_TYPE_PCF: 1 };
const VSM = { ...LIGHTS, SHADOWMAP_TYPE_VSM: 1 };
const BASIC = { ...LIGHTS, SHADOWMAP_TYPE_BASIC: 1 };
const REVERSED = { ...BASIC, USE_REVERSED_DEPTH_BUFFER: 1 };
const NO_SHADOWS = { NUM_DIR_LIGHTS: 1, RE_Direct: 1, UNROLLED_LOOP_INDEX: 0 };

const count = (text: string, part: string) => text.split(part).length - 1;
const patched = contactChunks(THREE);

describe('the contact-hardening shadow chunks', () => {
  it('start from three’s own chunks', () => {
    expect(THREE.shadowmap_pars_fragment).not.toContain('hardPointShadow');
    expect(THREE.lights_fragment_begin).not.toContain('contactShadow');
  });

  it('leave every other shadow type exactly as three draws it', () => {
    for (const defines of [PCF, VSM, NO_SHADOWS]) {
      expect(active(patched.shadowmap_pars_fragment, defines)).toBe(
        active(THREE.shadowmap_pars_fragment, defines),
      );
      expect(active(patched.lights_fragment_begin, defines)).toBe(
        active(THREE.lights_fragment_begin, defines),
      );
    }
  });

  it('give a raw depth map one lamp shadow and one sun shadow, and the sun its contact shadow', () => {
    const pars = active(patched.shadowmap_pars_fragment, BASIC);
    const lights = active(patched.lights_fragment_begin, BASIC);
    expect(count(pars, 'float getPointShadow(')).toBe(1);
    expect(count(pars, 'float contactShadow(')).toBe(1);
    expect(count(pars, 'uniform mat4 directionalShadowMatrix[')).toBe(1);
    expect(
      count(lights, 'contactShadow( directionalShadowMatrix[ i ], directionalShadowMap[ i ], '),
    ).toBe(1);
    expect(count(lights, 'getShadow( directionalShadowMap[ i ], ')).toBe(0);
    expect(count(lights, 'getShadow( spotShadowMap[ i ], ')).toBe(1);
  });

  it('keep three’s sun shadow where depth is reversed', () => {
    const pars = active(patched.shadowmap_pars_fragment, REVERSED);
    const lights = active(patched.lights_fragment_begin, REVERSED);
    expect(count(pars, 'float contactShadow(')).toBe(0);
    expect(count(pars, 'float getPointShadow(')).toBe(1);
    expect(count(lights, 'getShadow( directionalShadowMap[ i ], ')).toBe(1);
  });

  it('size the penumbra by the sun’s disc and sample it as set', () => {
    expect(CONTACT_PENUMBRA).toBeCloseTo(
      Math.tan(((SUN_DIAMETER_DEGREES / 2) * Math.PI) / 180),
      12,
    );
    const pars = patched.shadowmap_pars_fragment;
    expect(pars).toContain(`#define CONTACT_PENUMBRA ${CONTACT_PENUMBRA}`);
    expect(pars).toContain(`#define CONTACT_MIN_RADIUS ${CONTACT_RADII.least}`);
    expect(pars).toContain(`#define CONTACT_MAX_RADIUS ${CONTACT_RADII.most.toFixed(1)}`);
    expect(pars).toContain(`#define CONTACT_BLOCKER_SAMPLES ${CONTACT_SAMPLES.blockers}`);
    expect(pars).toContain(`#define CONTACT_FILTER_SAMPLES ${CONTACT_SAMPLES.filter}`);
    expect(pars).toContain(`#define CONTACT_LAMP_SAMPLES ${CONTACT_SAMPLES.lamp}`);
  });

  it('patch once, however often they are installed', () => {
    expect(contactChunks(patched)).toEqual(patched);
    installContactChunks();
    installContactChunks();
    expect(ShaderChunk.shadowmap_pars_fragment).toBe(patched.shadowmap_pars_fragment);
    expect(ShaderChunk.lights_fragment_begin).toBe(patched.lights_fragment_begin);
  });

  it('refuse a three whose chunks lost what they replace', () => {
    expect(() => contactChunks({ ...THREE, lights_fragment_begin: '' })).toThrow(
      /lights_fragment_begin/,
    );
    expect(() =>
      contactChunks({
        ...THREE,
        shadowmap_pars_fragment: THREE.shadowmap_pars_fragment.replaceAll('getPointShadow', 'x'),
      }),
    ).toThrow(/shadowmap_pars_fragment/);
  });
});
