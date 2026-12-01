import { z } from 'zod';
import { API_BASE, ErrorBody } from './common';
import { ROUTES, type RouteDef } from './routes';

type JsonSchema = Record<string, unknown>;

function toJsonSchema(schema: z.ZodType, io: 'input' | 'output'): JsonSchema {
  const json = z.toJSONSchema(schema, { io, unrepresentable: 'any' }) as JsonSchema;
  delete json.$schema;
  return json;
}

function parameters(route: RouteDef): JsonSchema[] {
  const out: JsonSchema[] = [];
  if (route.params) {
    const json = toJsonSchema(route.params, 'input');
    const props = (json.properties ?? {}) as Record<string, JsonSchema>;
    for (const [name, schema] of Object.entries(props)) {
      out.push({ name, in: 'path', required: true, schema });
    }
  }
  if (route.query) {
    const json = toJsonSchema(route.query, 'input');
    const props = (json.properties ?? {}) as Record<string, JsonSchema>;
    const required = new Set((json.required as string[] | undefined) ?? []);
    for (const [name, schema] of Object.entries(props)) {
      out.push({ name, in: 'query', required: required.has(name), schema });
    }
  }
  return out;
}

/** Builds an OpenAPI 3.1 document straight from the contract's route table. */
export function buildOpenApiDocument(opts: { version: string; serverUrl?: string }): JsonSchema {
  const paths: Record<string, Record<string, JsonSchema>> = {};
  const errorSchema = toJsonSchema(ErrorBody, 'output');

  for (const route of ROUTES as readonly RouteDef[]) {
    const path = API_BASE + route.path.replace(/:(\w+)/g, '{$1}');
    const operation: JsonSchema = {
      operationId: route.id,
      summary: route.summary,
      tags: [route.tag],
      parameters: parameters(route),
      responses: {
        default: { description: '错误', content: { 'application/json': { schema: errorSchema } } },
      },
    };
    if (route.body) {
      operation.requestBody = {
        required: true,
        content: { 'application/json': { schema: toJsonSchema(route.body, 'input') } },
      };
    } else if (route.bodyContentType === 'application/pdf') {
      operation.requestBody = {
        required: true,
        content: { 'application/pdf': { schema: { type: 'string', format: 'binary' } } },
      };
    }
    const responses = operation.responses as Record<string, unknown>;
    if (route.sse) {
      responses['200'] = {
        description: 'Server-Sent Events 流；每个事件的 `event:` 为类型，`data:` 为下述 JSON',
        content: { 'text/event-stream': { schema: toJsonSchema(route.sse, 'output') } },
      };
    } else if (route.response) {
      responses['200'] = {
        description: 'OK',
        content: { 'application/json': { schema: toJsonSchema(route.response, 'output') } },
      };
    } else {
      responses['200'] = { description: 'OK' };
    }
    paths[path] ??= {};
    paths[path][route.method.toLowerCase()] = operation;
  }

  return {
    openapi: '3.1.0',
    info: {
      title: 'Memory-Catch Local API',
      version: opts.version,
      description:
        'Memory-Catch 本地服务 API（v1）。所有界面（Web、侧边栏、未来的新前端）都只通过这套契约访问后端。',
    },
    servers: opts.serverUrl ? [{ url: opts.serverUrl }] : [],
    paths,
  };
}
