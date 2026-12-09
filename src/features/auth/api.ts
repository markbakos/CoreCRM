import { z } from "zod";
import { apiRequest } from "../../shared/lib/apiRequest";

const userSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
});

const sessionSchema = z.object({
  user: userSchema,
  workspaces: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      role: z.enum(["owner", "admin", "member"]),
    }),
  ),
});

export type Session = z.infer<typeof sessionSchema>;

export function getSession(signal?: AbortSignal) {
  return apiRequest("/api/session", sessionSchema, { signal });
}

export function signIn(credentials: { email: string; password: string }) {
  return apiRequest("/api/auth/sign-in/email", z.object({ user: userSchema }), {
    method: "POST",
    body: credentials,
  });
}

export function signOut() {
  return apiRequest("/api/auth/sign-out", z.object({ success: z.boolean() }), {
    method: "POST",
  });
}
