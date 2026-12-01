import { randomUUID } from 'node:crypto';

/** Short random id with a readable prefix, e.g. `c_3f9a…`. */
export function newId(prefix: string): string {
  return `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 20)}`;
}
