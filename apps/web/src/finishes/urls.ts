const files = import.meta.glob<string>('./textures/*/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
});

export const offersTexture = (_path: string): boolean => true;

export const textureUrl = (path: string): string | undefined => files[`./textures/${path}`];
