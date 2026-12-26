export interface TimerGl {
  getExtension(name: string): unknown;
  getParameter(name: number): unknown;
  createQuery(): unknown;
  deleteQuery(query: unknown): void;
  beginQuery(target: number, query: unknown): void;
  endQuery(target: number): void;
  getQueryParameter(query: unknown, name: number): unknown;
  readonly QUERY_RESULT: number;
  readonly QUERY_RESULT_AVAILABLE: number;
  readonly RENDERER?: number;
}

interface TimerExtension {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}

const isTimer = (value: unknown): value is TimerExtension =>
  typeof value === 'object' &&
  value !== null &&
  'TIME_ELAPSED_EXT' in value &&
  'GPU_DISJOINT_EXT' in value;

const MOST_WAITING = 8;

export interface GpuTimer {
  readonly supported: boolean;
  begin(): void;
  end(): void;
  take(): number[];
  pending(): number;
  dispose(): void;
}

export function gpuTimer(gl: TimerGl | undefined): GpuTimer {
  const found =
    gl && 'createQuery' in gl ? gl.getExtension('EXT_disjoint_timer_query_webgl2') : null;
  if (!gl || !isTimer(found))
    return {
      supported: false,
      begin() {},
      end() {},
      take: () => [],
      pending: () => 0,
      dispose() {},
    };
  const extension = found;
  const waiting: unknown[] = [];
  let open: unknown;
  let results: number[] = [];

  function collect() {
    while (waiting.length > 0) {
      const query = waiting[0];
      if (gl?.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE) !== true) return;
      waiting.shift();
      const disjoint = gl.getParameter(extension.GPU_DISJOINT_EXT) === true;
      const elapsed = gl.getQueryParameter(query, gl.QUERY_RESULT);
      gl.deleteQuery(query);
      if (!disjoint && typeof elapsed === 'number') results.push(elapsed / 1_000_000);
    }
  }

  return {
    supported: true,
    begin() {
      collect();
      if (open !== undefined || waiting.length >= MOST_WAITING) return;
      open = gl.createQuery();
      if (open === null || open === undefined) return void (open = undefined);
      gl.beginQuery(extension.TIME_ELAPSED_EXT, open);
    },
    end() {
      if (open === undefined) return;
      gl.endQuery(extension.TIME_ELAPSED_EXT);
      waiting.push(open);
      open = undefined;
    },
    take() {
      collect();
      const taken = results;
      results = [];
      return taken;
    },
    pending() {
      collect();
      return waiting.length;
    },
    dispose() {
      if (open !== undefined) gl.endQuery(extension.TIME_ELAPSED_EXT);
      for (const query of [...waiting, ...(open === undefined ? [] : [open])])
        gl.deleteQuery(query);
      waiting.length = 0;
      open = undefined;
    },
  };
}

interface NameExtension {
  UNMASKED_RENDERER_WEBGL: number;
}

const isName = (value: unknown): value is NameExtension =>
  typeof value === 'object' && value !== null && 'UNMASKED_RENDERER_WEBGL' in value;

export function gpuName(
  gl: Pick<TimerGl, 'getExtension' | 'getParameter' | 'RENDERER'>,
): string | undefined {
  const extension = gl.getExtension('WEBGL_debug_renderer_info');
  const name = isName(extension)
    ? gl.getParameter(extension.UNMASKED_RENDERER_WEBGL)
    : gl.RENDERER === undefined
      ? undefined
      : gl.getParameter(gl.RENDERER);
  return typeof name === 'string' && name.trim() !== '' ? name.trim() : undefined;
}
