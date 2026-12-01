import { refused } from '../core/errors';
import { DEFAULT_PAGE, MAX_PAGE, type Page, type PageInput } from './shapes';

const encode = (offset: number) => Buffer.from(`o${offset}`).toString('base64url');

function decode(cursor: string): number {
  const text = Buffer.from(cursor, 'base64url').toString();
  const offset = /^o(\d{1,9})$/.exec(text)?.[1];
  if (offset === undefined) {
    throw refused('invalid', 'The cursor is not one a list answered: leave it out to start over');
  }
  return Number(offset);
}

export function pageOf<T>(all: T[], { limit, cursor }: PageInput): Page<T> {
  const size = Math.min(MAX_PAGE, Math.max(1, limit ?? DEFAULT_PAGE));
  const from = cursor === undefined ? 0 : decode(cursor);
  const items = all.slice(from, from + size);
  const end = from + items.length;
  return { items, total: all.length, nextCursor: end < all.length ? encode(end) : null };
}
