import { copyFile, rename, rm } from 'node:fs/promises';

export type Rename = (from: string, to: string) => Promise<void>;

export async function moveFile(from: string, to: string, move: Rename = rename): Promise<void> {
  try {
    await move(from, to);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error;
    await copyFile(from, to);
    await rm(from, { force: true });
  }
}
