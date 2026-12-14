import { fromNodeHeaders } from "better-auth/node";
import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import type { Auth } from "./auth.js";

export function registerAuthRoutes(
  app: FastifyInstance,
  auth: Auth,
  pool: Pool,
  origin: string,
) {
  app.addHook("onRequest", async (request, reply) => {
    if (
      !request.routeOptions.url?.startsWith("/api/") &&
      !request.url.startsWith("/api/")
    )
      return;
    reply.header("cache-control", "no-store");
    reply.header("referrer-policy", "no-referrer");
    reply.header("x-content-type-options", "nosniff");
    // Cookie-authenticated writes must originate from this installation. An API key is sent on purpose in a
    // header no web page can add to another site's request, so it needs no origin.
    if (
      !["GET", "HEAD", "OPTIONS"].includes(request.method) &&
      !/^Bearer\s/i.test(request.headers.authorization ?? "") &&
      request.headers.origin !== origin
    ) {
      return reply.code(403).send({
        error: "FORBIDDEN",
        message: "Open this installation before making changes.",
      });
    }
  });

  app.route({
    method: ["GET", "POST"],
    url: "/api/auth/*",
    async handler(request, reply) {
      const path = request.url.split("?")[0];
      if (
        request.method !== "POST" ||
        !["/api/auth/sign-in/email", "/api/auth/sign-out"].includes(path ?? "")
      ) {
        return reply.code(404).send({ error: "NOT_FOUND" });
      }
      const headers = fromNodeHeaders(request.headers);
      headers.delete("content-length");
      // The socket address is trusted; arbitrary forwarded headers are not.
      headers.set("x-corecrm-client-ip", request.ip);
      const response = await auth.handler(
        new Request(new URL(request.url, origin), {
          method: request.method,
          headers,
          ...(request.body !== undefined
            ? { body: JSON.stringify(request.body) }
            : {}),
        }),
      );
      reply.code(response.status);
      response.headers.forEach((value, key) => {
        if (key !== "set-cookie") reply.header(key, value);
      });
      const cookies = response.headers.getSetCookie();
      if (cookies.length) reply.header("set-cookie", cookies);
      return reply.send(await response.text());
    },
  });

  app.get("/api/session", async (request, reply) => {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(request.headers),
    });
    if (!session) return reply.code(401).send({ error: "UNAUTHENTICATED" });
    const result = await pool.query<{ id: string; name: string; role: string }>(
      `select w.id, w.name, m.role from public.workspace_members m
       join public.workspaces w on w.id = m.workspace_id
       where m.user_id = $1 order by w.id`,
      [session.user.id],
    );
    if (!result.rowCount)
      return reply.code(403).send({
        error: "FORBIDDEN",
        message: "Your account has no active workspace membership.",
      });
    return {
      user: {
        id: session.user.id,
        name: session.user.name,
        email: session.user.email,
      },
      workspaces: result.rows,
    };
  });
}
