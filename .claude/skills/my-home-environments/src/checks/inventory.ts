import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { jsonOf } from '../client/json';

export const HOMES = ['vitest', 'browser', 'perf', 'nightly'] as const;

export const InventoryEntry = z.object({
  file: z.string().min(1),
  name: z.string().min(1),
  home: z.array(z.enum(HOMES)).min(1),
  note: z.string().min(1),
  by: z.literal('hand').optional(),
  now: z
    .string()
    .regex(/^[\w./-]+\.test\.tsx?: .+$/)
    .optional(),
});
export type InventoryEntry = z.infer<typeof InventoryEntry>;

export function readInventory(file: string): InventoryEntry[] {
  const inventory = jsonOf(z.array(InventoryEntry), readFileSync(file, 'utf8'));
  if (!inventory) throw new Error(`${file} is not an inventory of the checks`);
  return inventory;
}
