import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import type { Pool } from "pg";
import { z } from "zod";
import { insertPipeline } from "./pipeline-defaults.js";

export const ownerInputSchema = z
  .object({
    workspace: z.string().trim().min(1).max(100),
    name: z.string().trim().min(1).max(100),
    email: z.email().trim().toLowerCase().max(254),
    password: z.string().min(12).max(128),
  })
  .strict();

export const recoveryInputSchema = ownerInputSchema.pick({
  email: true,
  password: true,
});

export async function recoverAccount(
  pool: Pool,
  input: unknown,
): Promise<void> {
  const account = recoveryInputSchema.parse(input);
  const passwordHash = await hashPassword(account.password);
  const client = await pool.connect();
  try {
    await client.query("begin");
    const user = await client.query<{ id: string }>(
      "select id from public.auth_users where email = $1 for update",
      [account.email],
    );
    const userId = user.rows[0]?.id;
    if (!userId) throw new Error("Account not found.");
    const result = await client.query(
      `update public.auth_accounts set password = $2, "updatedAt" = now()
       where "userId" = $1 and "providerId" = 'credential'`,
      [userId, passwordHash],
    );
    if (result.rowCount !== 1)
      throw new Error("Credential account is missing or ambiguous.");
    await client.query('delete from public.auth_sessions where "userId" = $1', [
      userId,
    ]);
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

export async function provisionOwner(
  pool: Pool,
  input: unknown,
): Promise<"created" | "initialized"> {
  const owner = ownerInputSchema.parse(input);
  const passwordHash = await hashPassword(owner.password);
  const client = await pool.connect();
  try {
    await client.query("begin");
    // Serialize installers, including the initial empty database case.
    await client.query("select pg_advisory_xact_lock(19401731)");
    const existing = await client.query<{
      name: string;
      email: string;
      workspace: string;
    }>(
      `select u.name, u.email, w.name as workspace from public.workspace_members m
       join public.auth_users u on u.id = m.user_id
       join public.workspaces w on w.id = m.workspace_id where m.role = 'owner'`,
    );
    if (existing.rowCount) {
      const match = existing.rows[0];
      if (
        existing.rowCount !== 1 ||
        match?.email !== owner.email ||
        match.name !== owner.name ||
        match.workspace !== owner.workspace
      ) {
        throw new Error("Installation already has a different owner.");
      }
      await client.query("rollback");
      return "initialized";
    }
    const partial = await client.query(
      "select 1 from public.workspaces union all select 1 from public.auth_users limit 1",
    );
    if (partial.rowCount)
      throw new Error(
        "Installation has existing data; reconcile it before owner setup.",
      );
    const userId = randomUUID();
    const workspaceId = randomUUID();
    await client.query(
      `insert into public.auth_users (id, name, email, "emailVerified", "createdAt", "updatedAt")
       values ($1, $2, $3, false, now(), now())`,
      [userId, owner.name, owner.email],
    );
    await client.query(
      `insert into public.auth_accounts (id, "userId", "accountId", "providerId", password, "createdAt", "updatedAt")
       values ($1, $2, $2, 'credential', $3, now(), now())`,
      [randomUUID(), userId, passwordHash],
    );
    await client.query(
      "insert into public.workspaces (id, name) values ($1, $2)",
      [workspaceId, owner.workspace],
    );
    await client.query(
      "insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'owner')",
      [workspaceId, userId],
    );
    await insertPipeline(client, workspaceId, "Sales");
    await client.query("commit");
    return "created";
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}
