import type { Context } from 'hono';
import type { z } from 'zod';
import { badRequest } from '@memory-catch/core';

/** Validate responses against the contract outside production, so contract drift fails tests loudly. */
const VALIDATE_RESPONSES = process.env.NODE_ENV !== 'production';

export async function rawJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw badRequest('请求体不是合法的 JSON');
  }
}

export async function jsonBody<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T>> {
  return schema.parse(await rawJson(c));
}

/** Query params; repeated keys become arrays. */
export function queryOf<T extends z.ZodType>(c: Context, schema: T): z.infer<T> {
  const url = new URL(c.req.url);
  const out: Record<string, string | string[]> = {};
  for (const key of new Set(url.searchParams.keys())) {
    const all = url.searchParams.getAll(key);
    out[key] = all.length > 1 ? all : all[0]!;
  }
  return schema.parse(out);
}

export function paramsOf<T extends z.ZodType>(c: Context, schema: T): z.infer<T> {
  return schema.parse(c.req.param());
}

export function respond<T extends z.ZodType>(c: Context, schema: T, data: z.infer<T>, status: 200 | 201 = 200) {
  if (VALIDATE_RESPONSES) {
    const result = schema.safeParse(data);
    if (!result.success) throw new Error(`response does not match the contract: ${result.error.message}`);
  }
  return c.json(data as object, status);
}
