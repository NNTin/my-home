import { describe, expect, it } from 'vitest';

const sources = import.meta.glob<string>(['../piece-page/*.tsx', '../photos-panel/*.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

const WRITES = [
  /notesApi\.(create|update|remove)\(/,
  /photosApi\.update\([^)]*\{\s*subjects/,
  /photos\.update\([^)]*\{\s*(note|tags)\b/,
];

const writers = Object.entries(sources).filter(
  ([path, text]) => !path.includes('.test.') && WRITES.some((w) => w.test(text)),
);

describe('the writers of notes, photo links, photo notes and tags', () => {
  it('are found', () => {
    expect(writers.map(([path]) => path).sort()).toEqual([
      '../photos-panel/PhotoNoteTags.tsx',
      '../piece-page/Notes.tsx',
      '../piece-page/Photos.tsx',
    ]);
  });

  it.each(writers)('%s reads the edit mode', (_path, text) => {
    expect(text).toMatch(/import \{[^}]*\buseEditMode\b[^}]*\} from '\.\.\/editMode\/editMode'/);
    expect(text).toMatch(/const \[editing\] = useEditMode\(\)/);
  });
});
