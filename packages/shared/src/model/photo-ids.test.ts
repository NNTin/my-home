import { describe, expect, expectTypeOf, it } from 'vitest';
import type { z } from 'zod';
import { GeneratedImageId } from '../finishes/custom-texture';
import { PhotoId, PhotoRequestId } from './home-model';
import { FulfilPhotoRequestBody, PhotoParams, PhotoRequestParams } from './photos';

type Fulfil = z.infer<typeof FulfilPhotoRequestBody>;

describe('the ids of photos, photo requests and generated images', () => {
  it('are the same strings on the wire', () => {
    expect(PhotoParams.parse({ id: 'photo-1' })).toEqual({ id: 'photo-1' });
    expect(PhotoRequestParams.parse({ id: 'request-1' })).toEqual({ id: 'request-1' });
    expect(JSON.stringify(FulfilPhotoRequestBody.parse({ photoId: 'photo-1' }))).toBe(
      '{"photoId":"photo-1"}',
    );
    expect(GeneratedImageId.safeParse('photo-1').success).toBe(false);
  });

  it('do not stand in for each other', () => {
    expectTypeOf<PhotoRequestId>().not.toExtend<PhotoId>();
    expectTypeOf<PhotoId>().not.toExtend<PhotoRequestId>();
    expectTypeOf<GeneratedImageId>().not.toExtend<PhotoId>();
    expectTypeOf<string>().not.toExtend<PhotoId>();
  });

  it('refuse a photo request id where the photo that fulfils it is meant', () => {
    const photoId = PhotoId.parse('photo-1');
    const requestId = PhotoRequestId.parse('request-1');
    expectTypeOf({ photoId }).toExtend<Fulfil>();
    expectTypeOf({ photoId: requestId }).not.toExtend<Fulfil>();
  });
});
