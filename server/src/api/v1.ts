import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { ApiError, describeError } from "../http-errors.js";
import { held, isV1Request, replayed, useInjector } from "./bearer.js";
import { findPublicRoute, type PublicRoute } from "./registry.js";

// What makes /api/v1 a stable contract rather than the app's own routes under another name: only declared fields
// leave, the declared shape is enforced, records carry an ETag, and a caller can ask for just the fields it wants.

const selected = new WeakMap<object, string[]>();

/** The fields of one record in a response: the response itself, or the items of a list. */
export function recordShape(schema: z.ZodType): string[] | undefined {
  if (!(schema instanceof z.ZodObject)) return undefined;
  const shape = schema.shape as Record<string, z.ZodType>;
  const items = shape.items;
  if (items instanceof z.ZodArray && items.element instanceof z.ZodObject)
    return Object.keys(items.element.shape);
  return Object.keys(shape);
}

const publicRouteOf = (request: FastifyRequest): PublicRoute | undefined =>
  findPublicRoute(request.method, request.routeOptions.url ?? "");

export function registerV1(app: FastifyInstance) {
  useInjector(app);

  // `fields=a,b` is read here, because the routes themselves refuse query parameters they do not know.
  app.addHook("preHandler", async (request) => {
    if (!isV1Request(request)) return;
    const query = request.query;
    if (typeof query !== "object" || query === null || !("fields" in query))
      return;
    const { fields, ...rest } = query as Record<string, unknown>;
    request.query = rest;
    const route = publicRouteOf(request);
    const allowed = route && recordShape(route.response);
    const wanted =
      typeof fields === "string" ? fields.split(",").map((f) => f.trim()) : [];
    if (
      !allowed ||
      !wanted.length ||
      wanted.some((field) => !allowed.includes(field))
    )
      throw new ApiError(
        400,
        "VALIDATION",
        allowed
          ? `fields must be a comma-separated list of: ${allowed.join(", ")}.`
          : "This route does not support fields.",
      );
    selected.set(request.raw, wanted);
  });

  app.addHook("preSerialization", async (request, reply, payload) => {
    if (
      !isV1Request(request) ||
      reply.statusCode >= 300 ||
      held.has(request.raw)
    )
      return payload;
    const route = publicRouteOf(request);
    if (!route || payload === undefined || payload === null) return payload;
    // Exactly what would be sent, so dates and numbers are compared as the client will see them.
    const parsed = route.response.safeParse(
      JSON.parse(JSON.stringify(payload)),
    );
    if (!parsed.success) {
      app.log.error(
        { route: route.id, issues: parsed.error.issues.slice(0, 5) },
        "A response did not match its public declaration",
      );
      const { status, body } = describeError(new Error("contract"));
      reply.code(status);
      return {
        ...body,
        message: "The response did not match the API contract.",
      };
    }
    let data = parsed.data as Record<string, unknown>;
    const wanted = selected.get(request.raw);
    if (wanted) {
      const pick = (record: Record<string, unknown>) =>
        Object.fromEntries(wanted.map((field) => [field, record[field]]));
      data = Array.isArray(data.items)
        ? {
            ...data,
            items: (data.items as Record<string, unknown>[]).map(pick),
          }
        : pick(data);
    }
    if (typeof data.version === "number" && !wanted)
      reply.header("etag", `"${data.version}"`);
    if (replayed.has(request.raw)) reply.header("idempotent-replayed", "true");
    return data;
  });
}
