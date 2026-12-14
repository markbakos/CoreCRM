import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { publicRoutes } from "../api/registry.js";
import {
  McpFailure,
  type McpPrompt,
  type McpResource,
  type McpResourceTemplate,
} from "./protocol.js";
import { callRoute, keyCanUse } from "./tools.js";

// What an assistant can read without asking for it by name (resources) and ready-made requests a person can pick (prompts).
// Resources read through the same routes as the tools, so a key sees exactly what it is allowed to and no more.

const uuid = z.uuid();
const text = "text/plain";

const staticResources = [
  {
    uri: "corecrm://workspace",
    route: "workspace.whoami",
    name: "workspace",
    title: "This workspace and the person you act as",
    description:
      "The workspace, its currency and time zone, the person and role the key acts as, and the key's permissions.",
  },
  {
    uri: "corecrm://pipelines",
    route: "pipelines.list",
    name: "pipelines",
    title: "Pipelines and their stages",
    description:
      "Every pipeline with its stages, in order. Use the stage ids when creating or moving deals.",
  },
  {
    uri: "corecrm://custom-fields",
    route: "fields.list",
    name: "custom_fields",
    title: "Custom fields",
    description: "The custom fields defined for companies, contacts and deals.",
  },
  {
    uri: "corecrm://tags",
    route: "tags.list",
    name: "tags",
    title: "Tags",
    description: "Every tag with how many records use it.",
  },
  {
    uri: "corecrm://views",
    route: "views.list",
    name: "views",
    title: "Saved views",
    description: "Saved filters and sorts for lists.",
  },
] as const;

const recordKinds = [
  {
    path: "companies",
    route: "companies.get",
    param: "recordId",
    noun: "company",
    type: "company",
  },
  {
    path: "contacts",
    route: "contacts.get",
    param: "recordId",
    noun: "contact",
    type: "contact",
  },
  {
    path: "deals",
    route: "deals.get",
    param: "dealId",
    noun: "deal",
    type: "deal",
  },
  {
    path: "tasks",
    route: "tasks.get",
    param: "taskId",
    noun: "task",
    type: null,
  },
] as const;

const routeById = (id: string) =>
  publicRoutes().find((route) => route.id === id)!;

export function buildResources(
  app: FastifyInstance,
  key: string,
  workspaceId: string,
  scopes: readonly string[],
) {
  const can = (id: string) => keyCanUse(routeById(id), scopes);
  const items: McpResource[] = staticResources
    .filter((resource) => can(resource.route))
    .map((resource) => ({
      uri: resource.uri,
      name: resource.name,
      title: resource.title,
      description: resource.description,
      mimeType: text,
    }));
  const templates: McpResourceTemplate[] = [
    ...recordKinds
      .filter((kind) => can(kind.route))
      .map((kind) => ({
        uriTemplate: `corecrm://${kind.path}/{id}`,
        name: kind.noun,
        title: `A ${kind.noun}`,
        description: `One ${kind.noun}, by its id.`,
        mimeType: text,
      })),
    ...recordKinds
      .filter(
        (kind) => kind.type && can(kind.route) && can("activities.timeline"),
      )
      .map((kind) => ({
        uriTemplate: `corecrm://${kind.path}/{id}/timeline`,
        name: `${kind.noun}_timeline`,
        title: `Timeline of a ${kind.noun}`,
        description: `What happened on one ${kind.noun}: notes, changes and tasks, newest first.`,
        mimeType: text,
      })),
  ];

  async function read(uri: string) {
    const notFound = new McpFailure(-32002, "Resource not found.");
    const fixed = staticResources.find((resource) => resource.uri === uri);
    let route;
    let args: Record<string, unknown> = {};
    if (fixed) {
      if (!can(fixed.route)) throw notFound;
      route = routeById(fixed.route);
    } else {
      const match =
        /^corecrm:\/\/(companies|contacts|deals|tasks)\/([0-9a-f-]{36})(\/timeline)?$/i.exec(
          uri,
        );
      if (!match || !uuid.safeParse(match[2]).success) throw notFound;
      const kind = recordKinds.find(
        (candidate) => candidate.path === match[1],
      )!;
      if (match[3]) {
        if (!kind.type || !can("activities.timeline")) throw notFound;
        route = routeById("activities.timeline");
        args = { type: kind.type, recordId: match[2] };
      } else {
        route = routeById(kind.route);
        args = { [kind.param]: match[2] };
      }
      if (!keyCanUse(route, scopes)) throw notFound;
    }
    const answer = await callRoute(app, key, workspaceId, route, args);
    if (answer.isError) {
      if (answer.status === 404 || answer.status === 403) throw notFound;
      throw new McpFailure(
        -32603,
        answer.content[0]?.text ?? "The resource could not be read.",
      );
    }
    return { uri, mimeType: text, text: answer.content[0]!.text };
  }
  return { items, templates, read };
}

const needId = (value: string | undefined, label: string) => {
  if (!value || !uuid.safeParse(value).success)
    throw new McpFailure(-32602, `${label} must be a record id.`);
  return value;
};
const needText = (value: string | undefined, label: string, max = 2000) => {
  if (!value?.trim() || value.length > max)
    throw new McpFailure(
      -32602,
      `${label} is required (up to ${max} characters).`,
    );
  return value;
};
const user = (text: string) => [
  { role: "user" as const, content: { type: "text" as const, text } },
];

type PromptDef = McpPrompt & { needs: string[] };
const promptDefs: PromptDef[] = [
  {
    name: "daily_briefing",
    title: "Brief me on today",
    description:
      "Summarise what needs attention today: overdue and due tasks, deals with no next step and what teammates changed.",
    needs: ["my_day", "calendar"],
    render: () =>
      user(
        "Use my_day and calendar to brief me on today. List what is overdue, what is due today and anything coming this week, then the open deals that have no next task, then what my teammates changed lately. Keep it short and put the most urgent first. Do not change anything in the CRM.",
      ),
  },
  {
    name: "deal_review",
    title: "Review a deal",
    description:
      "Review one deal: where it stands, what happened lately, risks and a suggested next step.",
    needs: ["deals_get", "activities_timeline"],
    arguments: [
      { name: "dealId", description: "The deal's id", required: true },
    ],
    render: (args) =>
      user(
        `Review the deal ${needId(args.dealId, "dealId")}. Read it with deals_get and its recent history with activities_timeline (type deal). Tell me its stage, amount and owner, what has happened lately, whether it looks stuck and why, and one concrete next step. Only suggest changes; do not make any unless I ask.`,
      ),
  },
  {
    name: "log_call_note",
    title: "Log a call or meeting",
    description:
      "Write up what was said on a call or meeting as a note on a company, contact or deal.",
    needs: ["notes_create"],
    arguments: [
      { name: "type", description: "company, contact or deal", required: true },
      { name: "recordId", description: "The record's id", required: true },
      {
        name: "summary",
        description: "What happened, in your own words",
        required: true,
      },
    ],
    render: (args) => {
      if (!["company", "contact", "deal"].includes(args.type ?? ""))
        throw new McpFailure(-32602, "type must be company, contact or deal.");
      return user(
        `Add a note to the ${args.type} ${needId(args.recordId, "recordId")} with notes_create (kind call). Turn what I tell you below into a clear note of a few lines, keeping names, numbers and dates exactly. If I mention follow-ups, list them at the end but do not create tasks unless I ask.\n\nWhat I said:\n<notes>\n${needText(args.summary, "summary")}\n</notes>`,
      );
    },
  },
  {
    name: "pipeline_health",
    title: "Check pipeline health",
    description:
      "Look through a pipeline for deals that are stuck, missing an amount or an owner, or overdue to close.",
    needs: ["pipelines_list", "deals_list"],
    render: () =>
      user(
        "Use pipelines_list to see my pipelines, then deals_list for each. Point out deals that look stuck, are past their expected close date, or have no amount or owner, and give me a short count per stage. Only report; do not change anything.",
      ),
  },
];

/** The prompts whose tools this key can use. */
export function buildPrompts(toolNames: readonly string[]): McpPrompt[] {
  const names = new Set(toolNames);
  return promptDefs
    .filter((prompt) => prompt.needs.every((tool) => names.has(tool)))
    .map(({ needs: _needs, ...prompt }) => prompt);
}
