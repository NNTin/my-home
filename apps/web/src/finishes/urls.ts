const files = import.meta.glob<string>('./textures/*/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
});

export const textureUrl = (path: string): string | undefined => files[`./textures/${path}`];
