import type { Nav } from './nav';

export interface Hop {
  node: number;
  jump: boolean;
}

type Entry = readonly [number, number];

function heapPush(heap: Entry[], item: Entry) {
  let at = heap.length;
  heap.push(item);
  while (at > 0) {
    const parent = (at - 1) >> 1;
    const above = heap[parent];
    if (!above || above[0] <= item[0]) break;
    heap[at] = above;
    heap[parent] = item;
    at = parent;
  }
}

function heapPop(heap: Entry[]): Entry | undefined {
  const top = heap[0];
  const last = heap.pop();
  if (!last || heap.length === 0) return top;
  heap[0] = last;
  let at = 0;
  for (;;) {
    let least = at;
    for (const child of [at * 2 + 1, at * 2 + 2])
      if ((heap[child]?.[0] ?? Infinity) < (heap[least]?.[0] ?? Infinity)) least = child;
    const [here, lower] = [heap[at], heap[least]];
    if (least === at || !here || !lower) return top;
    heap[at] = lower;
    heap[least] = here;
    at = least;
  }
}

export function findPath(
  nav: Nav,
  from: number,
  to: number,
  blocked: (node: number) => boolean = () => false,
): Hop[] | undefined {
  const goal = nav.nodes[to];
  if (!goal || !nav.nodes[from] || blocked(to)) return undefined;
  const ahead = (index: number) => {
    const node = nav.nodes[index];
    return node ? Math.hypot(node.x - goal.x, node.z - goal.z, node.y - goal.y) : Infinity;
  };
  const cost = new Map<number, number>([[from, 0]]);
  const came = new Map<number, Hop>();
  const open: Entry[] = [[ahead(from), from]];
  const done = new Set<number>();
  for (let next = heapPop(open); next; next = heapPop(open)) {
    const at = next[1];
    if (at === to) break;
    if (done.has(at)) continue;
    done.add(at);
    for (const edge of nav.edgesOf(at)) {
      if (done.has(edge.to) || blocked(edge.to)) continue;
      const reached = (cost.get(at) ?? Infinity) + edge.cost;
      if (reached >= (cost.get(edge.to) ?? Infinity)) continue;
      cost.set(edge.to, reached);
      came.set(edge.to, { node: at, jump: edge.jump });
      heapPush(open, [reached + ahead(edge.to), edge.to]);
    }
  }
  if (from !== to && !came.has(to)) return undefined;
  const hops: Hop[] = [];
  for (let at = to; at !== from;) {
    const back = came.get(at);
    if (!back) return undefined;
    hops.unshift({ node: at, jump: back.jump });
    at = back.node;
  }
  return [{ node: from, jump: false }, ...hops];
}

export function pathCost(nav: Nav, hops: readonly Hop[]): number {
  let sum = 0;
  for (let i = 1; i < hops.length; i++) {
    const [before, here] = [hops[i - 1], hops[i]];
    const edge = nav
      .edgesOf(before?.node ?? -1)
      .find((candidate) => candidate.to === here?.node && candidate.jump === here.jump);
    sum += edge?.cost ?? Infinity;
  }
  return sum;
}

function clear(nav: Nav, from: number, to: number): boolean {
  const [a, b] = [nav.nodes[from], nav.nodes[to]];
  if (!a || !b || Math.abs(a.y - b.y) > 1e-3) return false;
  const steps = Math.ceil((Math.hypot(b.x - a.x, b.z - a.z) / nav.options.cell) * 3);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const column = Math.floor((a.x + (b.x - a.x) * t) / nav.options.cell);
    const row = Math.floor((a.z + (b.z - a.z) * t) / nav.options.cell);
    const flat = nav.at(column, row).some((index) => {
      const node = nav.nodes[index];
      return node !== undefined && Math.abs(node.y - a.y) <= 1e-3;
    });
    if (!flat) return false;
  }
  return true;
}

export function straighten(nav: Nav, hops: readonly Hop[]): Hop[] {
  const kept: Hop[] = [];
  let anchor = 0;
  while (anchor < hops.length) {
    const here = hops[anchor];
    if (!here) break;
    kept.push(here);
    let far = anchor + 1;
    while (
      far + 1 < hops.length &&
      !hops[far]?.jump &&
      !hops[far + 1]?.jump &&
      clear(nav, here.node, hops[far + 1]?.node ?? -1)
    )
      far++;
    anchor = far;
  }
  return kept;
}
