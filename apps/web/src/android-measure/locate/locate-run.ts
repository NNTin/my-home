import type { Scope } from '../../scope/scope';
import type { Figure } from '../../walk/figure';
import type { DepthRequest } from '../locate-kept';
import type { LocateOutcome } from '../locate-report';
import type { LocateParams } from './params';
import type { PhotoTap } from '../../walk/arPhoto';
import type { WalkEvidence } from './walk-evidence-store';

export interface LocateOptions {
  overlay: HTMLElement;
  root?: HTMLElement;
  end?: HTMLElement;
  scope: Scope;
  channel: string;
  depth: DepthRequest;
  record?: boolean;
  commit?: string | undefined;
  params?: LocateParams;
  quiet?: boolean;
  onPose?(figure: Figure): void;
  photos?: PhotoTap;
}

export const overlayRoot = (options: LocateOptions) => options.root ?? options.overlay;

export interface LocateRecordingFile {
  name: string;
  bytes: Uint8Array<ArrayBuffer>;
  seconds: number;
}

export interface LocateRun {
  outcome: LocateOutcome;
  recording?: LocateRecordingFile;
  evidence?: WalkEvidence;
  last?: Figure | undefined;
  diagnostics?: Promise<string>;
}
