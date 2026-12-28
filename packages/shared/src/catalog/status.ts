import type { ParamValues } from './params';

export const STATUS_KINDS = ['unit', 'device', 'screen', 'node', 'box', 'module'] as const;
export type StatusKind = (typeof STATUS_KINDS)[number];

export const STATUS_ELEMENT_ID = /^[a-z]+(?:-[0-9]+)*$/;

export interface StatusElement {
  id: string;
  kind: StatusKind;
  at: [number, number, number];
  size?: [number, number];
}

export type StatusOf = (values: ParamValues) => StatusElement[];

export const statusId = (placementId: string, elementId: string) => `${placementId}/${elementId}`;
