export const PROTOCOL_VERSION: string;
export const DEFAULT_POLICY: string;
export function withPolicy(html: string, policy?: string): string;

export interface HostToolCall {
  name: string;
  arguments?: Record<string, unknown>;
}

export interface HostOptions {
  callTool(call: HostToolCall): Promise<unknown>;
  input?: Record<string, unknown>;
  result?: unknown;
  context?: Record<string, unknown>;
  hostInfo?: { name: string; version: string };
}

export interface PlayedHost {
  context: Record<string, unknown>;
  app: unknown;
  modelContext: {
    content?: { type: string; text?: string }[];
    structuredContent?: Record<string, unknown>;
  }[];
  readonly viewerState: Record<string, unknown> | undefined;
  capture(request: {
    width: number;
    height: number;
    camera?: { position: number[]; target: number[]; fov: number };
  }): Promise<unknown>;
  sizes: { width: number; height: number }[];
  calls: HostToolCall[];
  unknown: string[];
  initialized: Promise<void>;
  onSize: ((size: { width: number; height: number }) => void) | undefined;
  notify(method: string, params: unknown): void;
  request(method: string, params: unknown): Promise<unknown>;
  sendInput(args: Record<string, unknown>): void;
  sendResult(result: unknown): void;
  setContext(changed: Record<string, unknown>): void;
  teardown(): Promise<unknown>;
  receive(message: unknown): void;
}

export function createHost(options: HostOptions & { send(message: unknown): void }): PlayedHost;

export function mountHost(
  container: HTMLElement,
  options: HostOptions & { html: string; policy?: string },
): { host: PlayedHost; frame: HTMLIFrameElement; remove(): void };
