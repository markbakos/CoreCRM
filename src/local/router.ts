import type { FastifyInstance } from "fastify";
import { describeError } from "../../server/src/http-errors";

type LocalRequest = {
  params: Record<string, string>;
  query: Record<string, string>;
  body: unknown;
  headers: Record<string, string>;
  ip: string;
  url: string;
};

type Handler = (request: LocalRequest, reply: LocalReply) => unknown;
type Route = {
  method: string;
  keys: string[];
  pattern: RegExp;
  handler: Handler;
};

class LocalReply {
  status = 200;
  readonly headers = new Headers();
  payload: unknown = undefined;
  sent = false;
  code(status: number) {
    this.status = status;
    return this;
  }
  header(name: string, value: string) {
    this.headers.set(name, value);
    return this;
  }
  send(payload?: unknown) {
    this.payload = payload;
    this.sent = true;
    return this;
  }
}

// Just enough of Fastify's route registration for the shared server route modules to run in the browser.
export class LocalApp {
  private readonly routes: Route[] = [];

  private add(method: string, path: string, handler: Handler) {
    const keys: string[] = [];
    const source = path.replace(/:([A-Za-z]+)/g, (_match, key: string) => {
      keys.push(key);
      return "([^/]+)";
    });
    this.routes.push({
      method,
      keys,
      pattern: new RegExp(`^${source}$`),
      handler,
    });
  }
  get(path: string, ...rest: [Handler] | [unknown, Handler]) {
    this.add("GET", path, rest[rest.length - 1] as Handler);
  }
  post(path: string, ...rest: [Handler] | [unknown, Handler]) {
    this.add("POST", path, rest[rest.length - 1] as Handler);
  }
  put(path: string, ...rest: [Handler] | [unknown, Handler]) {
    this.add("PUT", path, rest[rest.length - 1] as Handler);
  }
  patch(path: string, ...rest: [Handler] | [unknown, Handler]) {
    this.add("PATCH", path, rest[rest.length - 1] as Handler);
  }
  delete(path: string, ...rest: [Handler] | [unknown, Handler]) {
    this.add("DELETE", path, rest[rest.length - 1] as Handler);
  }

  // The route modules are written against Fastify; only its registration methods are used.
  asFastify() {
    return this as unknown as FastifyInstance;
  }

  async handle(method: string, url: URL, body: unknown): Promise<Response> {
    const route = this.routes.find(
      (candidate) =>
        candidate.method === method && candidate.pattern.test(url.pathname),
    );
    if (!route)
      return json(404, {
        statusCode: 404,
        error: "Not Found",
        message: "Route not found",
      });
    const match = route.pattern.exec(url.pathname);
    const params: Record<string, string> = {};
    route.keys.forEach((key, index) => {
      params[key] = decodeURIComponent(match?.[index + 1] ?? "");
    });
    const reply = new LocalReply();
    try {
      const result = await route.handler(
        {
          params,
          query: Object.fromEntries(url.searchParams),
          body,
          headers: {},
          ip: "127.0.0.1",
          url: url.pathname + url.search,
        },
        reply,
      );
      const payload = reply.sent ? reply.payload : result;
      return respond(reply.status, reply.headers, payload);
    } catch (error) {
      const { status, body: errorBody } = describeError(error);
      return json(status, errorBody);
    }
  }
}

function json(status: number, body: unknown) {
  return respond(status, new Headers(), body);
}

function respond(status: number, headers: Headers, payload: unknown) {
  if (typeof payload === "string") {
    if (!headers.has("content-type"))
      headers.set("content-type", "text/plain; charset=utf-8");
    return new Response(payload, { status, headers });
  }
  headers.set("content-type", "application/json; charset=utf-8");
  return new Response(payload === undefined ? "" : JSON.stringify(payload), {
    status,
    headers,
  });
}
