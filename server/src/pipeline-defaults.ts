import type { PoolClient } from "pg";

export const defaultStages = [
  { name: "New", kind: "open" },
  { name: "Qualified", kind: "open" },
  { name: "Proposal", kind: "open" },
  { name: "Negotiation", kind: "open" },
  { name: "Won", kind: "won" },
  { name: "Lost", kind: "lost" },
] as const;

export type StageInput = {
  id?: string | undefined;
  name: string;
  kind: "open" | "won" | "lost";
};

export async function insertPipeline(
  client: PoolClient,
  workspaceId: string,
  name: string,
  stages: readonly StageInput[] = defaultStages,
) {
  const position = await client.query<{ next: number }>(
    "select coalesce(max(position) + 1, 0)::int as next from public.pipelines where workspace_id = $1",
    [workspaceId],
  );
  const pipeline = await client.query<{ id: string }>(
    "insert into public.pipelines (workspace_id, name, position) values ($1, $2, $3) returning id",
    [workspaceId, name, position.rows[0]?.next ?? 0],
  );
  const id = pipeline.rows[0]?.id;
  if (!id) throw new Error("Pipeline was not created.");
  for (const [index, stage] of stages.entries())
    await client.query(
      `insert into public.pipeline_stages (workspace_id, pipeline_id, name, kind, position)
       values ($1, $2, $3, $4, $5)`,
      [workspaceId, id, stage.name, stage.kind, index],
    );
  return id;
}

export const pipelineTemplates = {
  sales: { name: "Sales", stages: defaultStages },
  simple: {
    name: "Pipeline",
    stages: [
      { name: "Lead", kind: "open" },
      { name: "In conversation", kind: "open" },
      { name: "Won", kind: "won" },
      { name: "Lost", kind: "lost" },
    ],
  },
  services: {
    name: "Projects",
    stages: [
      { name: "Enquiry", kind: "open" },
      { name: "Discovery call", kind: "open" },
      { name: "Quote sent", kind: "open" },
      { name: "Negotiation", kind: "open" },
      { name: "Booked", kind: "won" },
      { name: "Declined", kind: "lost" },
    ],
  },
} as const satisfies Record<
  string,
  { name: string; stages: readonly StageInput[] }
>;

export type PipelineTemplateId = keyof typeof pipelineTemplates;
export const pipelineTemplateIds = Object.keys(pipelineTemplates) as [
  PipelineTemplateId,
  ...PipelineTemplateId[],
];
