export function nth<T>(list: readonly T[], k: number): T {
  const item = list[k];
  if (item === undefined) throw new Error(`There is no item ${k} of ${list.length}.`);
  return item;
}
