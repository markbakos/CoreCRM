import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  entities,
  fieldSelect,
  fieldTypes,
  loadFieldDefs,
  normaliseValue,
  type Choice,
  type FieldDef,
} from "./custom-values.js";
import { currencyCode } from "./currency.js";
import { ApiError } from "./http-errors.js";
import { requireAdmin, type WorkspaceAccess } from "./roles.js";

const colors = [
  "gray",
  "red",
  "orange",
  "yellow",
  "green",
  "teal",
  "blue",
  "purple",
] as const;
const choiceSchema = z.strictObject({
  id: z
    .string()
    .regex(/^[a-z0-9_]{1,40}$/)
    .optional(),
  label: z.string().trim().min(1).max(60),
  color: z.enum(colors).optional(),
  archived: z.boolean().optional(),
});
export const optionsSchema = z.strictObject({
  choices: z.array(choiceSchema).min(1).max(50).optional(),
  currency: currencyCode.optional(),
  decimals: z.number().int().min(0).max(6).optional(),
});

const slug = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 30);

// Gives every choice a stable id and checks that none disappeared.
export function normaliseOptions(
  type: (typeof fieldTypes)[number],
  raw: z.infer<typeof optionsSchema>,
  previous: Choice[] = [],
) {
  if (type === "choice" || type === "multichoice") {
    if (!raw.choices)
      throw new ApiError(400, "VALIDATION", "Add at least one choice.");
    const used = new Set(raw.choices.map((c) => c.id).filter(Boolean));
    const choices: Choice[] = raw.choices.map((choice) => {
      let id = choice.id;
      if (!id) {
        const base = slug(choice.label) || "choice";
        id = base;
        for (let n = 2; used.has(id); n++) id = `${base}_${n}`;
        used.add(id);
      }
      return {
        id,
        label: choice.label,
        ...(choice.color ? { color: choice.color } : {}),
        ...(choice.archived ? { archived: true } : {}),
      };
    });
    if (new Set(choices.map((c) => c.id)).size !== choices.length)
      throw new ApiError(400, "VALIDATION", "Two choices have the same id.");
    for (const old of previous)
      if (!choices.some((c) => c.id === old.id))
        throw new ApiError(
          400,
          "VALIDATION",
          `The choice "${old.label}" is in use and cannot be removed. Archive it instead.`,
        );
    return { choices };
  }
  if (type === "money") return raw.currency ? { currency: raw.currency } : {};
  if (type === "number")
    return raw.decimals === undefined ? {} : { decimals: raw.decimals };
  return {};
}

const createSchema = z.strictObject({
  entity: z.enum(entities),
  key: z
    .string()
    .regex(/^[a-z][a-z0-9_]{0,39}$/)
    .optional(),
  label: z.string().trim().min(1).max(60),
  type: z.enum(fieldTypes),
  options: optionsSchema.default({}),
  required: z.boolean().default(false),
  defaultValue: z.unknown().optional(),
  help: z.string().trim().max(200).nullable().default(null),
  pinned: z.boolean().default(false),
});
const updateSchema = z.strictObject({
  label: z.string().trim().min(1).max(60).optional(),
  type: z.enum(fieldTypes).optional(),
  options: optionsSchema.optional(),
  required: z.boolean().optional(),
  defaultValue: z.unknown().optional(),
  help: z.string().trim().max(200).nullable().optional(),
  pinned: z.boolean().optional(),
  archivedAt: z.iso.datetime({ offset: true }).nullable().optional(),
  expectedVersion: z.number().int().positive().max(2_147_483_647),
});
const reorderSchema = z.strictObject({
  entity: z.enum(entities),
  ids: z.array(z.uuid()).min(1).max(100),
});

const maxActiveFields = 60;
const maxPinned = 2;

export function registerCustomFieldRoutes(
  app: FastifyInstance,
  access: WorkspaceAccess,
) {
  const base = "/api/workspaces/:workspaceId/custom-fields";
  type P = { workspaceId: string };

  app.get<{ Params: P }>(base, async (request) =>
    access(request, request.params.workspaceId, async (client) => {
      const query = z
        .strictObject({
          entity: z.enum(entities).optional(),
          archived: z.enum(["exclude", "include"]).default("exclude"),
        })
        .parse(request.query);
      const result = await client.query<FieldDef>(
        `select ${fieldSelect} from public.custom_fields
         where workspace_id = $1 and ($2::text is null or entity = $2)
           and ($3 = 'include' or archived_at is null)
         order by entity, position, created_at, id`,
        [request.params.workspaceId, query.entity ?? null, query.archived],
      );
      return { items: result.rows };
    }),
  );

  app.post<{ Params: P }>(base, async (request, reply) => {
    const field = await access(
      request,
      request.params.workspaceId,
      async (client, member) => {
        requireAdmin(member);
        const input = createSchema.parse(request.body);
        const workspaceId = request.params.workspaceId;
        const key = input.key ?? (slug(input.label) || "field");
        if (!/^[a-z]/.test(key))
          throw new ApiError(
            400,
            "VALIDATION",
            "A field key must start with a letter.",
          );
        const defs = await loadFieldDefs(client, workspaceId, input.entity);
        if (defs.filter((d) => !d.archivedAt).length >= maxActiveFields)
          throw new ApiError(
            409,
            "LIMIT",
            `A workspace can have ${maxActiveFields} active fields per record type.`,
          );
        if (
          input.pinned &&
          defs.filter((d) => d.pinned && !d.archivedAt).length >= maxPinned
        )
          throw new ApiError(
            409,
            "LIMIT",
            `At most ${maxPinned} fields can be shown on a card.`,
          );
        let finalKey = key;
        if (!input.key)
          for (let n = 2; defs.some((d) => d.key === finalKey); n++)
            finalKey = `${key}_${n}`.slice(0, 40);
        const options = normaliseOptions(input.type, input.options);
        const draft = {
          type: input.type,
          label: input.label,
          options,
        } as FieldDef;
        const defaultValue =
          input.defaultValue === undefined || input.defaultValue === null
            ? null
            : normaliseValue(draft, input.defaultValue, {
                memberIds: new Set(),
              });
        if (input.type === "user" && defaultValue !== null)
          throw new ApiError(
            400,
            "VALIDATION",
            "A person field cannot have a default.",
          );
        try {
          const result = await client.query<FieldDef>(
            `insert into public.custom_fields
               (id, workspace_id, entity, key, label, type, options, required, default_value, help, position, pinned)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
               coalesce((select max(position) + 1 from public.custom_fields where workspace_id = $2 and entity = $3), 0), $11)
             returning ${fieldSelect}`,
            [
              randomUUID(),
              workspaceId,
              input.entity,
              finalKey,
              input.label,
              input.type,
              JSON.stringify(options),
              input.required,
              defaultValue === null ? null : JSON.stringify(defaultValue),
              input.help,
              input.pinned,
            ],
          );
          return result.rows[0];
        } catch (error) {
          if ((error as { code?: string }).code === "23505")
            throw new ApiError(
              409,
              "CONFLICT",
              `A field with the key "${finalKey}" already exists.`,
            );
          throw error;
        }
      },
    );
    return reply.code(201).send(field);
  });

  app.patch<{ Params: P & { fieldId: string } }>(
    `${base}/:fieldId`,
    async (request) =>
      access(request, request.params.workspaceId, async (client, member) => {
        requireAdmin(member);
        const fieldId = z.uuid().parse(request.params.fieldId);
        const input = updateSchema.parse(request.body);
        const workspaceId = request.params.workspaceId;
        const current = (
          await client.query<FieldDef>(
            `select ${fieldSelect} from public.custom_fields where workspace_id = $1 and id = $2 for update`,
            [workspaceId, fieldId],
          )
        ).rows[0];
        if (!current) throw new ApiError(404, "NOT_FOUND", "Field not found.");
        if (current.version !== input.expectedVersion)
          throw new ApiError(
            409,
            "CONFLICT",
            "This field has changed. Reload and try again.",
          );
        const type = input.type ?? current.type;
        if (
          type !== current.type &&
          !(current.type === "text" && type === "longtext")
        )
          throw new ApiError(
            400,
            "VALIDATION",
            "A field's type cannot change, except from short text to long text. Add a new field instead.",
          );
        const options =
          input.options !== undefined
            ? normaliseOptions(type, input.options, current.options.choices)
            : current.options;
        const required = input.required ?? current.required;
        const pinned = input.pinned ?? current.pinned;
        const archivedAt =
          input.archivedAt === undefined
            ? current.archivedAt
            : input.archivedAt;
        if (archivedAt && !current.archivedAt) {
          // A view that filters or sorts on the field would stop working.
          const used = await client.query<{ name: string }>(
            `select name from public.views
             where workspace_id = $1 and entity = $2 and archived_at is null and position($3 in config::text) > 0 limit 1`,
            [workspaceId, current.entity, `"custom.${current.key}"`],
          );
          if (used.rows[0])
            throw new ApiError(
              409,
              "CONFLICT",
              `The view "${used.rows[0].name}" uses this field. Change or delete that view first.`,
            );
        }
        if (!archivedAt && current.archivedAt) {
          const active = await client.query<{ n: number }>(
            "select count(*)::int as n from public.custom_fields where workspace_id = $1 and entity = $2 and archived_at is null",
            [workspaceId, current.entity],
          );
          if (active.rows[0]!.n >= maxActiveFields)
            throw new ApiError(
              409,
              "LIMIT",
              `A workspace can have ${maxActiveFields} active fields per record type.`,
            );
        }
        if (pinned && !current.pinned && !archivedAt) {
          const count = await client.query<{ n: number }>(
            "select count(*)::int as n from public.custom_fields where workspace_id = $1 and entity = $2 and pinned and archived_at is null",
            [workspaceId, current.entity],
          );
          if (count.rows[0]!.n >= maxPinned)
            throw new ApiError(
              409,
              "LIMIT",
              `At most ${maxPinned} fields can be shown on a card.`,
            );
        }
        const draft = { ...current, type, options } as FieldDef;
        const rawDefault =
          input.defaultValue === undefined
            ? current.defaultValue
            : input.defaultValue;
        const defaultValue =
          rawDefault === null || rawDefault === undefined
            ? null
            : normaliseValue(draft, rawDefault, { memberIds: new Set() });
        const result = await client.query<FieldDef>(
          `update public.custom_fields set label = $3, type = $4, options = $5, required = $6,
           default_value = $7, help = $8, pinned = $9, archived_at = $10
         where workspace_id = $1 and id = $2 returning ${fieldSelect}`,
          [
            workspaceId,
            fieldId,
            input.label ?? current.label,
            type,
            JSON.stringify(options),
            required,
            defaultValue === null ? null : JSON.stringify(defaultValue),
            input.help === undefined ? current.help : input.help,
            pinned && !archivedAt,
            archivedAt,
          ],
        );
        return result.rows[0];
      }),
  );

  app.post<{ Params: P }>(`${base}/order`, async (request, reply) =>
    access(request, request.params.workspaceId, async (client, member) => {
      requireAdmin(member);
      const input = reorderSchema.parse(request.body);
      if (new Set(input.ids).size !== input.ids.length)
        throw new ApiError(400, "VALIDATION", "Each field can be listed once.");
      const existing = await loadFieldDefs(
        client,
        request.params.workspaceId,
        input.entity,
      );
      // Fields that were not listed keep their order after the listed ones.
      const rest = existing
        .map((d) => d.id)
        .filter((id) => !input.ids.includes(id));
      const all = [...input.ids, ...rest];
      if (input.ids.some((id) => !existing.some((d) => d.id === id)))
        throw new ApiError(404, "NOT_FOUND", "Field not found.");
      await client.query(
        `update public.custom_fields f set position = o.position
         from unnest($3::uuid[]) with ordinality as o(id, position)
         where f.workspace_id = $1 and f.entity = $2 and f.id = o.id`,
        [request.params.workspaceId, input.entity, all],
      );
      return undefined;
    }).then(() => reply.code(204).send()),
  );
}
