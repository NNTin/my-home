import { afterEach, describe, expect, it } from 'vitest';
import { forgetModelReports, modelLoaded, modelReports, modelsWarmed } from './report';

afterEach(forgetModelReports);

describe('the model report', () => {
  it('keeps what loading a model took, and adds the time to link and upload it', () => {
    modelLoaded({ id: 'cat.chili', bytes: 255_000, fetchMs: 12, parseMs: 57, triangles: 3000 });
    expect(modelReports()).toEqual([
      { id: 'cat.chili', bytes: 255_000, fetchMs: 12, parseMs: 57, triangles: 3000 },
    ]);
    modelsWarmed(['cat.chili', 'cat.other'], 40);
    expect(modelReports()).toEqual([
      { id: 'cat.chili', bytes: 255_000, fetchMs: 12, parseMs: 57, triangles: 3000, warmMs: 40 },
    ]);
  });
});
