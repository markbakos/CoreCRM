import type { z } from "zod";

export class RequestError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
export type ApiRequestOptions = Omit<
  RequestInit,
  "body" | "headers" | "credentials" | "cache"
> & { body?: unknown };
export async function apiRequest<T>(
  path: string,
  schema: z.ZodType<T>,
  { body, ...options }: ApiRequestOptions = {},
): Promise<T> {
  if (!path.startsWith("/api/"))
    throw new Error("Expected an application API path.");
  let response: Response;
  try {
    response = await fetch(path, {
      ...options,
      credentials: "same-origin",
      cache: "no-store",
      ...(body !== undefined
        ? {
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          }
        : {}),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError")
      throw error;
    throw new RequestError(
      0,
      "Cannot reach CoreCRM. Check your connection and try again.",
    );
  }
  if (!response.ok) {
    const messages: Record<number, string> = {
      400: "Check the fields and try again.",
      401: "Your session has expired. Sign in again.",
      403: "Your account no longer has access to this workspace.",
      404: "The record or workspace is unavailable.",
      409: "This record changed. Your draft is preserved. Load the latest version to review it before saving again.",
      429: "Too many attempts. Wait a minute before trying again.",
    };
    throw new RequestError(
      response.status,
      messages[response.status] ??
        "The request could not be completed. Try again.",
    );
  }
  try {
    return schema.parse(await response.json());
  } catch {
    throw new RequestError(
      502,
      "CoreCRM returned an unexpected response. Refresh and try again.",
    );
  }
}
