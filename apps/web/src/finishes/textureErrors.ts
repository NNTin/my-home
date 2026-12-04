export class TextureHttpError extends Error {
  constructor(
    readonly url: string,
    readonly status: number,
  ) {
    super(`${url}: HTTP ${status}`);
  }
}

export const transientTextureError = (error: unknown) =>
  error instanceof TypeError || (error instanceof TextureHttpError && error.status >= 500);
