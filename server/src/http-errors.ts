import { ZodError } from "zod";

export class ApiError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly headers?: Record<string, string>,
  ) {
    super(message);
  }
}

// One mapping from thrown errors to API responses, shared by the server and the in-browser local mode.
export function describeError(error: unknown): {
  status: number;
  body: Record<string, unknown>;
  headers?: Record<string, string>;
} {
  if (error instanceof ApiError)
    return {
      status: error.statusCode,
      body:
        "payload" in error && typeof error.payload === "object" && error.payload
          ? (error.payload as Record<string, unknown>)
          : { error: error.code, message: error.message },
      ...(error.headers ? { headers: error.headers } : {}),
    };
  if (error instanceof ZodError)
    return {
      status: 400,
      body: {
        error: "VALIDATION",
        message: "Check the record fields and filters.",
      },
    };
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? error.code
      : undefined;
  if (["23001", "23505", "40001", "40P01"].includes(String(code)))
    return {
      status: 409,
      body: {
        error: "CONFLICT",
        message: "This record changed. Reload it before trying again.",
      },
    };
  if (["23503", "23514"].includes(String(code)))
    return {
      status: 400,
      body: {
        error: "VALIDATION",
        message: "Check the record fields and linked records.",
      },
    };
  if (
    code === "FST_ERR_CTP_INVALID_JSON_BODY" ||
    code === "FST_ERR_CTP_EMPTY_JSON_BODY"
  )
    return {
      status: 400,
      body: { error: "VALIDATION", message: "Send a valid JSON request." },
    };
  if (code === "FST_ERR_CTP_BODY_TOO_LARGE")
    return {
      status: 413,
      body: { error: "VALIDATION", message: "The request is too large." },
    };
  return {
    status: 500,
    body: {
      statusCode: 500,
      error: "Internal Server Error",
      message: "Internal Server Error",
    },
  };
}
