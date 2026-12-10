import { z } from "zod";
import { apiRequest } from "../../shared/lib/apiRequest";

const statusSchema = z.object({
  needsSetup: z.boolean(),
  requiresSetupCode: z.boolean(),
});
export type SetupStatus = z.infer<typeof statusSchema>;

export type PipelineTemplate = "sales" | "simple" | "services";
type SetupInput = {
  workspace: string;
  name: string;
  email: string;
  password: string;
  currency: string;
  template: PipelineTemplate;
  timeZone?: string;
  setupCode?: string;
};

export const getSetupStatus = (signal?: AbortSignal) =>
  apiRequest("/api/setup/status", statusSchema, { signal });

export const completeSetup = (input: SetupInput) =>
  apiRequest("/api/setup", z.object({ workspaceId: z.uuid() }), {
    method: "POST",
    body: input,
    trustServerMessage: true,
  });
