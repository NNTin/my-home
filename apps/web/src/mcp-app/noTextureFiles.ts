import type { LoadCustomTexture, LoadTexture } from '../finishes/load';

const NONE = 'This viewer draws tints only';

export const textureUrl = (_path: string): string | undefined => undefined;

export const loadFromNetwork: LoadTexture = () => Promise.reject(new Error(NONE));

export const loadCustomFromNetwork: LoadCustomTexture = () => Promise.resolve(undefined);
