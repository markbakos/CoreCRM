import { entityTable } from "./custom-values.js";
import type { FastifyInstance } from "fastify";
import type { PoolClient } from "pg";
import { z } from "zod";
import { recordActivity } from "./activities.js";
import {
  maxMethods,
  normaliseEmail,
  normalisePhone,
} from "./contact-methods.js";
import { loadFieldDefs, type CustomValues } from "./custom-values.js";
import { ApiError } from "./http-errors.js";
import { recordSelects } from "./relationships.js";
import type { WorkspaceAccess } from "./roles.js";

const mergeEntities = z.enum(["company", "contact"]);
type MergeEntity = z.infer<typeof mergeEntities>;
const table = entityTable;
const undoDays = 7;
const maxGroups = 50;

// ---- How records are recognised as the same ----

const companyNameKey = (alias: string) =>
  `nullif(regexp_replace(regexp_replace(lower(${alias}.name),
    '\\m(inc|llc|ltd|gmbh|corp|corporation|company|limited|co|sa|bv|plc)\\M\\.?', '', 'g'), '[^a-z0-9]+', '', 'g'), '')`;
const domainKey = (alias: string) =>
  `nullif(regexp_replace(lower(coalesce(${alias}.domain, '')), '^www\\.', ''), '')`;
const phoneKey = (expr: string) =>
  `case when length(regexp_replace(${expr}, '\\D', '', 'g')) >= 7 then regexp_replace(${expr}, '[^\\d+]', '', 'g') end`;

// Every (record, kind of key, key) the workspace has, for companies or contacts.
const keyRows = {
  company: `
    select id, 'website' as rule, ${domainKey("c")} as key from public.companies c where workspace_id = $1 and archived_at is null
    union all
    select id, 'name', ${companyNameKey("c")} from public.companies c where workspace_id = $1 and archived_at is null`,
  contact: `
    select id, 'email' as rule, lower(email) as key from public.contacts where workspace_id = $1 and archived_at is null and email <> ''
    union all
    select m.contact_id, 'email', m.value_normalized from public.contact_methods m
      join public.contacts k on k.workspace_id = m.workspace_id and k.id = m.contact_id
      where m.workspace_id = $1 and m.kind = 'email' and k.archived_at is null
    union all
    select id, 'phone', ${phoneKey("phone")} from public.contacts where workspace_id = $1 and archived_at is null and phone <> ''
    union all
    select m.contact_id, 'phone', ${phoneKey("m.value_normalized")} from public.contact_methods m
      join public.contacts k on k.workspace_id = m.workspace_id and k.id = m.contact_id
      where m.workspace_id = $1 and m.kind = 'phone' and k.archived_at is null
    union all
    select id, 'name and company', lower(name) || '|' || company_id::text from public.contacts
      where workspace_id = $1 and archived_at is null and company_id is not null`,
} as const;

const ruleLabel: Record<string, string> = {
  website: "Same website",
  name: "Similar name",
  email: "Same email address",
  phone: "Same phone number",
  "name and company": "Same name at the same company",
};

async function findGroups(
  client: PoolClient,
  workspaceId: string,
  entity: MergeEntity,
) {
  const groups = await client.query<{
    rule: string;
    key: string;
    ids: string[];
  }>(
    `with k as (${keyRows[entity]})
     select rule, key, array_agg(distinct id) as ids from k where key is not null
     group by rule, key having count(distinct id) > 1
     order by count(distinct id) desc, rule, key limit ${maxGroups}`,
    [workspaceId],
  );
  const wanted = [...new Set(groups.rows.flatMap((g) => g.ids))];
  const records = wanted.length
    ? await client.query(
        `select ${recordSelects[entity]} from public.${table[entity]} where workspace_id = $1 and id = any($2::uuid[])`,
        [workspaceId, wanted],
      )
    : { rows: [] };
  const byId = new Map(records.rows.map((row) => [row.id as string, row]));
  return groups.rows.map((g) => ({
    rule: g.rule,
    reason: ruleLabel[g.rule] ?? g.rule,
    key: g.key,
    records: g.ids.map((id) => byId.get(id)).filter(Boolean),
  }));
}

const checkSchema = z.strictObject({
  entity: mergeEntities,
  name: z.string().trim().max(100).optional(),
  domain: z.string().trim().max(253).optional(),
  email: z.string().trim().max(254).optional(),
  phone: z.string().trim().max(50).optional(),
  // Further emails and phones typed on the record.
  emails: z.array(z.string().trim().max(254)).max(10).optional(),
  phones: z.array(z.string().trim().max(50)).max(10).optional(),
  companyId: z.uuid().nullable().optional(),
  excludeId: z.uuid().optional(),
});

async function checkDuplicates(
  client: PoolClient,
  workspaceId: string,
  input: z.infer<typeof checkSchema>,
) {
  const found = new Map<string, { id: string; name: string; reason: string }>();
  const add = (rows: { id: string; name: string }[], reason: string) => {
    for (const row of rows)
      if (!found.has(row.id)) found.set(row.id, { ...row, reason });
  };
  const exclude = input.excludeId ?? "00000000-0000-0000-0000-000000000000";
  if (input.entity === "company") {
    const domain = input.domain?.toLowerCase().replace(/^www\./, "");
    if (domain)
      add(
        (
          await client.query(
            `select id, name from public.companies c where workspace_id = $1 and id <> $3 and archived_at is null
             and ${domainKey("c")} = $2 limit 5`,
            [workspaceId, domain, exclude],
          )
        ).rows,
        ruleLabel.website!,
      );
    if (input.name)
      add(
        (
          await client.query(
            `select id, name from public.companies c where workspace_id = $1 and id <> $3 and archived_at is null
             and ${companyNameKey("c")} = (select nullif(regexp_replace(regexp_replace(lower($2),
               '\\m(inc|llc|ltd|gmbh|corp|corporation|company|limited|co|sa|bv|plc)\\M\\.?', '', 'g'), '[^a-z0-9]+', '', 'g'), '')) limit 5`,
            [workspaceId, input.name, exclude],
          )
        ).rows,
        ruleLabel.name!,
      );
  } else {
    for (const email of [input.email, ...(input.emails ?? [])])
      if (email)
        add(
          (
            await client.query(
              `select k.id, k.name from public.contacts k where k.workspace_id = $1 and k.id <> $3 and k.archived_at is null
             and (lower(k.email) = $2 or exists (select 1 from public.contact_methods m where m.workspace_id = k.workspace_id
                  and m.contact_id = k.id and m.kind = 'email' and m.value_normalized = $2)) limit 5`,
              [workspaceId, normaliseEmail(email), exclude],
            )
          ).rows,
          ruleLabel.email!,
        );
    for (const raw of [input.phone, ...(input.phones ?? [])]) {
      const phone = raw ? normalisePhone(raw) : "";
      if (phone.replace(/\D/g, "").length >= 7)
        add(
          (
            await client.query(
              `select k.id, k.name from public.contacts k where k.workspace_id = $1 and k.id <> $3 and k.archived_at is null
             and (${phoneKey("k.phone")} = $2 or exists (select 1 from public.contact_methods m where m.workspace_id = k.workspace_id
                  and m.contact_id = k.id and m.kind = 'phone' and ${phoneKey("m.value_normalized")} = $2)) limit 5`,
              [workspaceId, phone, exclude],
            )
          ).rows,
          ruleLabel.phone!,
        );
    }
    if (input.name && input.companyId)
      add(
        (
          await client.query(
            `select id, name from public.contacts where workspace_id = $1 and id <> $4 and archived_at is null
             and lower(name) = lower($2) and company_id = $3 limit 5`,
            [workspaceId, input.name, input.companyId, exclude],
          )
        ).rows,
        ruleLabel["name and company"]!,
      );
  }
  return [...found.values()].slice(0, 5);
}

// ---- Merging ----

type Pick = "survivor" | "merged" | "both";
const mergeSchema = z.strictObject({
  entity: mergeEntities,
  survivorId: z.uuid(),
  mergedId: z.uuid(),
  // Per field: keep the survivor's value, take the other record's, or (notes) keep both.
  pick: z
    .record(z.string().max(60), z.enum(["survivor", "merged", "both"]))
    .default({}),
});

type Row = Record<string, unknown> & {
  id: string;
  version: number;
  custom: CustomValues;
};
const plainFields = {
  company: ["name", "domain", "industry", "notes"],
  contact: ["name", "email", "phone", "job_title", "notes", "company_id"],
} as const;

const isEmpty = (value: unknown) =>
  value === null || value === undefined || value === "";

function chooseValue(
  key: string,
  survivor: unknown,
  merged: unknown,
  pick: Record<string, Pick>,
) {
  const choice = pick[key];
  if (choice === "merged") return merged;
  if (
    choice === "both" &&
    key === "notes" &&
    typeof survivor === "string" &&
    typeof merged === "string" &&
    survivor &&
    merged &&
    survivor !== merged
  )
    return `${survivor}\n\n${merged}`.slice(0, 5000);
  if (choice === "survivor") return survivor;
  // Without a choice, fill what the survivor is missing.
  return isEmpty(survivor) ? merged : survivor;
}

type Relinked = {
  contactIds: string[];
  dealIds: string[];
  dealContacts: { id: string; contactId: string }[];
  taskIds: string[];
  noteIds: string[];
  newTagIds: string[];
  newMethodIds: string[];
};

async function ids(client: PoolClient, sql: string, params: unknown[]) {
  return (await client.query<{ id: string }>(sql, params)).rows.map(
    (r) => r.id,
  );
}

async function runMerge(
  client: PoolClient,
  workspaceId: string,
  actorId: string,
  input: z.infer<typeof mergeSchema>,
) {
  const { entity, survivorId, mergedId, pick } = input;
  if (survivorId === mergedId)
    throw new ApiError(
      400,
      "VALIDATION",
      "Pick two different records to merge.",
    );
  const t = `public.${table[entity]}`;
  const rows = (
    await client.query<Row>(
      `select to_jsonb(x) as j, x.id, x.version, x.custom from ${t} x
       where x.workspace_id = $1 and x.id = any($2::uuid[]) and x.archived_at is null order by x.id for update`,
      [workspaceId, [survivorId, mergedId]],
    )
  ).rows as unknown as (Row & { j: Row })[];
  const survivor = rows.find((r) => r.id === survivorId);
  const merged = rows.find((r) => r.id === mergedId);
  if (!survivor || !merged)
    throw new ApiError(
      404,
      "NOT_FOUND",
      "One of these records no longer exists or is archived.",
    );

  // New values for the survivor.
  const next: Record<string, unknown> = {};
  for (const column of plainFields[entity]) {
    const key = column.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
    next[column] = chooseValue(key, survivor.j[column], merged.j[column], pick);
  }
  const defs = await loadFieldDefs(client, workspaceId, entity);
  const custom: CustomValues = { ...survivor.custom };
  for (const def of defs) {
    const value = chooseValue(
      `custom.${def.key}`,
      survivor.custom[def.key],
      merged.custom[def.key],
      pick,
    );
    if (value === null || value === undefined) delete custom[def.key];
    else custom[def.key] = value;
  }
  const before = Object.fromEntries(
    [...plainFields[entity]].map((c) => [c, survivor.j[c]]),
  );

  const relinked: Relinked = {
    contactIds: [],
    dealIds: [],
    dealContacts: [],
    taskIds: [],
    noteIds: [],
    newTagIds: [],
    newMethodIds: [],
  };
  try {
    if (entity === "company") {
      // A deal and its contact must agree on the company, so detach the contacts while both move.
      const dealContacts = (
        await client.query<{ id: string; contact_id: string }>(
          "select id, contact_id from public.deals where workspace_id = $1 and company_id = $2 and contact_id is not null",
          [workspaceId, mergedId],
        )
      ).rows;
      relinked.dealContacts = dealContacts.map((d) => ({
        id: d.id,
        contactId: d.contact_id,
      }));
      if (dealContacts.length)
        await client.query(
          "update public.deals set contact_id = null where workspace_id = $1 and id = any($2::uuid[])",
          [workspaceId, dealContacts.map((d) => d.id)],
        );
      relinked.contactIds = await ids(
        client,
        "update public.contacts set company_id = $2 where workspace_id = $1 and company_id = $3 returning id",
        [workspaceId, survivorId, mergedId],
      );
      relinked.dealIds = await ids(
        client,
        "update public.deals set company_id = $2 where workspace_id = $1 and company_id = $3 returning id",
        [workspaceId, survivorId, mergedId],
      );
      if (dealContacts.length)
        await client.query(
          `update public.deals d set contact_id = x.contact_id
           from unnest($2::uuid[], $3::uuid[]) as x(id, contact_id) where d.workspace_id = $1 and d.id = x.id`,
          [
            workspaceId,
            dealContacts.map((d) => d.id),
            dealContacts.map((d) => d.contact_id),
          ],
        );
      relinked.taskIds = await ids(
        client,
        "update public.tasks set company_id = $2 where workspace_id = $1 and company_id = $3 returning id",
        [workspaceId, survivorId, mergedId],
      );
    } else {
      relinked.dealIds = await ids(
        client,
        "update public.deals set contact_id = $2 where workspace_id = $1 and contact_id = $3 returning id",
        [workspaceId, survivorId, mergedId],
      );
      relinked.taskIds = await ids(
        client,
        "update public.tasks set contact_id = $2 where workspace_id = $1 and contact_id = $3 returning id",
        [workspaceId, survivorId, mergedId],
      );
    }
  } catch (error) {
    if (
      (error as { constraint?: string }).constraint ===
      "deals_contact_company_match"
    )
      throw new ApiError(
        409,
        "CONFLICT",
        "A deal of the contact being merged belongs to a different company than the contact you keep. Change that deal's company first.",
      );
    throw error;
  }
  relinked.noteIds = await ids(
    client,
    "update public.notes set subject_id = $3 where workspace_id = $1 and subject_type = $2 and subject_id = $4 returning id",
    [workspaceId, entity, survivorId, mergedId],
  );
  relinked.newTagIds = (
    await client.query<{ tag_id: string }>(
      `insert into public.record_tags (workspace_id, tag_id, subject_type, subject_id)
       select workspace_id, tag_id, subject_type, $3 from public.record_tags
       where workspace_id = $1 and subject_type = $2 and subject_id = $4
       on conflict do nothing returning tag_id`,
      [workspaceId, entity, survivorId, mergedId],
    )
  ).rows.map((r) => r.tag_id);

  if (entity === "contact") {
    // Emails and numbers that would otherwise be lost become further ones on the survivor.
    const have = await client.query<{ kind: string; value_normalized: string }>(
      "select kind, value_normalized from public.contact_methods where workspace_id = $1 and contact_id = $2",
      [workspaceId, survivorId],
    );
    const known = new Set(
      have.rows.map((r) => `${r.kind}:${r.value_normalized}`),
    );
    if (next.email) known.add(`email:${normaliseEmail(String(next.email))}`);
    if (next.phone) known.add(`phone:${normalisePhone(String(next.phone))}`);
    const offered: { kind: "email" | "phone"; value: string; label: string }[] =
      [];
    for (const [kind, column] of [
      ["email", "email"],
      ["phone", "phone"],
    ] as const) {
      for (const source of [survivor.j[column], merged.j[column]])
        if (typeof source === "string" && source)
          offered.push({ kind, value: source, label: "work" });
    }
    const theirs = await client.query<{
      kind: "email" | "phone";
      value: string;
      label: string;
    }>(
      "select kind, value, label from public.contact_methods where workspace_id = $1 and contact_id = $2 order by position",
      [workspaceId, mergedId],
    );
    offered.push(...theirs.rows);
    let room = maxMethods - have.rowCount!;
    for (const method of offered) {
      const normalised =
        method.kind === "email"
          ? normaliseEmail(method.value)
          : normalisePhone(method.value);
      if (!normalised || known.has(`${method.kind}:${normalised}`) || room <= 0)
        continue;
      known.add(`${method.kind}:${normalised}`);
      room--;
      relinked.newMethodIds.push(
        (
          await client.query<{ id: string }>(
            `insert into public.contact_methods (workspace_id, contact_id, kind, label, value, value_normalized, position)
             values ($1, $2, $3, $4, $5, $6, (select coalesce(max(position) + 1, 0) from public.contact_methods where workspace_id = $1 and contact_id = $2))
             returning id`,
            [
              workspaceId,
              survivorId,
              method.kind,
              method.label,
              method.value,
              normalised,
            ],
          )
        ).rows[0]!.id,
      );
    }
  }

  const columns = plainFields[entity];
  await client.query(
    `update ${t} set ${columns.map((c, i) => `${c} = $${i + 3}`).join(", ")}, custom = $${columns.length + 3}
     where workspace_id = $1 and id = $2`,
    [
      workspaceId,
      survivorId,
      ...columns.map((c) => next[c]),
      JSON.stringify(custom),
    ],
  );
  const after = (
    await client.query<{ version: number }>(
      `select version from ${t} where workspace_id = $1 and id = $2`,
      [workspaceId, survivorId],
    )
  ).rows[0]!;
  await client.query(
    `update ${t} set archived_at = statement_timestamp() where workspace_id = $1 and id = $2`,
    [workspaceId, mergedId],
  );

  const snapshot = {
    survivorBefore: { ...before, custom: survivor.custom },
    survivorAfter: {
      ...Object.fromEntries(columns.map((c) => [c, next[c]])),
      custom,
      version: after.version,
    },
    merged: merged.j,
    relinked,
  };
  const record = (
    await client.query<{ id: string }>(
      `insert into public.merges (workspace_id, entity, survivor_id, merged_id, snapshot, merged_by)
       values ($1, $2, $3, $4, $5, $6) returning id`,
      [
        workspaceId,
        entity,
        survivorId,
        mergedId,
        JSON.stringify(snapshot),
        actorId,
      ],
    )
  ).rows[0]!;
  await recordActivity(
    client,
    workspaceId,
    actorId,
    { type: entity, id: survivorId },
    "merged",
    {
      name: merged.j.name,
      mergeId: record.id,
    },
  );
  await recordActivity(
    client,
    workspaceId,
    actorId,
    { type: entity, id: mergedId },
    "merged_into",
    {
      name: survivor.j.name,
      mergeId: record.id,
    },
  );
  const result = await client.query(
    `select ${recordSelects[entity]} from ${t} where workspace_id = $1 and id = $2`,
    [workspaceId, survivorId],
  );
  return { mergeId: record.id, survivor: result.rows[0] };
}

async function undoMerge(
  client: PoolClient,
  workspaceId: string,
  actorId: string,
  mergeId: string,
) {
  const merge = (
    await client.query<{
      id: string;
      entity: MergeEntity;
      survivor_id: string;
      merged_id: string;
      snapshot: {
        survivorBefore: Record<string, unknown> & { custom: CustomValues };
        survivorAfter: Record<string, unknown> & {
          custom: CustomValues;
          version: number;
        };
        relinked: Relinked;
      };
      expired: boolean;
      undone_at: string | null;
    }>(
      `select id, entity, survivor_id, merged_id, snapshot, undone_at,
         merged_at < statement_timestamp() - interval '${undoDays} days' as expired
       from public.merges where workspace_id = $1 and id = $2 for update`,
      [workspaceId, mergeId],
    )
  ).rows[0];
  if (!merge) throw new ApiError(404, "NOT_FOUND", "Merge not found.");
  if (merge.undone_at)
    throw new ApiError(409, "CONFLICT", "This merge was already undone.");
  if (merge.expired)
    throw new ApiError(
      409,
      "CONFLICT",
      `A merge can be undone for ${undoDays} days.`,
    );
  const {
    entity,
    survivor_id: survivorId,
    merged_id: mergedId,
    snapshot,
  } = merge;
  const r = snapshot.relinked;
  const t = `public.${table[entity]}`;
  const loser = (
    await client.query<{ archived_at: string | null }>(
      `select archived_at from ${t} where workspace_id = $1 and id = $2 for update`,
      [workspaceId, mergedId],
    )
  ).rows[0];
  if (!loser?.archived_at)
    throw new ApiError(
      409,
      "CONFLICT",
      "The merged record has been restored already.",
    );

  if (entity === "company") {
    // Contacts and deals only go back if they still belong to the surviving company,
    // and a deal's contact only if nobody changed it since the merge.
    const detached = await ids(
      client,
      `update public.deals d set contact_id = null
       from unnest($2::uuid[], $3::uuid[]) as x(id, contact_id)
       where d.workspace_id = $1 and d.id = x.id and d.company_id = $4 and d.contact_id = x.contact_id
       returning d.id`,
      [
        workspaceId,
        r.dealContacts.map((d) => d.id),
        r.dealContacts.map((d) => d.contactId),
        survivorId,
      ],
    );
    await client.query(
      "update public.contacts set company_id = $3 where workspace_id = $1 and id = any($2::uuid[]) and company_id = $4",
      [workspaceId, r.contactIds, mergedId, survivorId],
    );
    await client.query(
      "update public.deals set company_id = $3 where workspace_id = $1 and id = any($2::uuid[]) and company_id = $4",
      [
        workspaceId,
        // A deal whose contact was changed since stays with the survivor.
        r.dealIds.filter(
          (id) =>
            detached.includes(id) || !r.dealContacts.some((d) => d.id === id),
        ),
        mergedId,
        survivorId,
      ],
    );
    const restorable = r.dealContacts.filter((d) => detached.includes(d.id));
    if (restorable.length)
      await client.query(
        `update public.deals d set contact_id = x.contact_id
         from unnest($2::uuid[], $3::uuid[]) as x(id, contact_id)
         where d.workspace_id = $1 and d.id = x.id and d.contact_id is null and d.company_id = $4`,
        [
          workspaceId,
          restorable.map((d) => d.id),
          restorable.map((d) => d.contactId),
          mergedId,
        ],
      );
    await client.query(
      "update public.tasks set company_id = $3 where workspace_id = $1 and id = any($2::uuid[]) and company_id = $4",
      [workspaceId, r.taskIds, mergedId, survivorId],
    );
  } else {
    await client.query(
      "update public.deals set contact_id = $3 where workspace_id = $1 and id = any($2::uuid[]) and contact_id = $4",
      [workspaceId, r.dealIds, mergedId, survivorId],
    );
    await client.query(
      "update public.tasks set contact_id = $3 where workspace_id = $1 and id = any($2::uuid[]) and contact_id = $4",
      [workspaceId, r.taskIds, mergedId, survivorId],
    );
    await client.query(
      "delete from public.contact_methods where workspace_id = $1 and id = any($2::uuid[])",
      [workspaceId, r.newMethodIds],
    );
  }
  await client.query(
    "update public.notes set subject_id = $4 where workspace_id = $1 and subject_type = $2 and id = any($3::uuid[]) and subject_id = $5",
    [workspaceId, entity, r.noteIds, mergedId, survivorId],
  );
  await client.query(
    "delete from public.record_tags where workspace_id = $1 and subject_type = $2 and subject_id = $3 and tag_id = any($4::uuid[])",
    [workspaceId, entity, survivorId, r.newTagIds],
  );
  // Put back what the merge changed in the survivor, unless it has been edited since.
  const current = (
    await client.query<{ version: number }>(
      `select version from ${t} where workspace_id = $1 and id = $2`,
      [workspaceId, survivorId],
    )
  ).rows[0]!;
  const columns = plainFields[entity];
  if (current.version === snapshot.survivorAfter.version)
    await client.query(
      `update ${t} set ${columns.map((c, i) => `${c} = $${i + 3}`).join(", ")}, custom = $${columns.length + 3}
       where workspace_id = $1 and id = $2`,
      [
        workspaceId,
        survivorId,
        ...columns.map((c) => snapshot.survivorBefore[c]),
        JSON.stringify(snapshot.survivorBefore.custom),
      ],
    );
  await client.query(
    `update ${t} set archived_at = null where workspace_id = $1 and id = $2`,
    [workspaceId, mergedId],
  );
  await client.query(
    "update public.merges set undone_at = statement_timestamp() where workspace_id = $1 and id = $2",
    [workspaceId, mergeId],
  );
  await recordActivity(
    client,
    workspaceId,
    actorId,
    { type: entity, id: survivorId },
    "merge_undone",
    { mergeId },
  );
  await recordActivity(
    client,
    workspaceId,
    actorId,
    { type: entity, id: mergedId },
    "merge_undone",
    { mergeId },
  );
  return {
    survivor: (
      await client.query(
        `select ${recordSelects[entity]} from ${t} where workspace_id = $1 and id = $2`,
        [workspaceId, survivorId],
      )
    ).rows[0],
    restored: (
      await client.query(
        `select ${recordSelects[entity]} from ${t} where workspace_id = $1 and id = $2`,
        [workspaceId, mergedId],
      )
    ).rows[0],
  };
}

export function registerDuplicateRoutes(
  app: FastifyInstance,
  access: WorkspaceAccess,
) {
  const base = "/api/workspaces/:workspaceId";
  type P = { workspaceId: string };

  app.get<{ Params: P }>(`${base}/duplicates`, async (request) =>
    access(request, request.params.workspaceId, async (client) => {
      const { entity } = z
        .strictObject({ entity: mergeEntities })
        .parse(request.query);
      const groups = await findGroups(
        client,
        request.params.workspaceId,
        entity,
      );
      return { items: groups };
    }),
  );
  // Merges that can still be undone, newest first.
  app.get<{ Params: P }>(`${base}/merges`, async (request) =>
    access(request, request.params.workspaceId, async (client) => {
      const { entity } = z
        .strictObject({ entity: mergeEntities })
        .parse(request.query);
      const result = await client.query(
        `select m.id, m.entity, m.survivor_id as "survivorId", m.merged_id as "mergedId",
           m.merged_at as "mergedAt", u.name as "mergedBy",
           coalesce(s.name, c.name, '') as "survivorName", coalesce(o.name, d.name, '') as "mergedName"
         from public.merges m
         left join public.auth_users u on u.id = m.merged_by
         left join public.companies s on m.entity = 'company' and s.workspace_id = m.workspace_id and s.id = m.survivor_id
         left join public.contacts c on m.entity = 'contact' and c.workspace_id = m.workspace_id and c.id = m.survivor_id
         left join public.companies o on m.entity = 'company' and o.workspace_id = m.workspace_id and o.id = m.merged_id
         left join public.contacts d on m.entity = 'contact' and d.workspace_id = m.workspace_id and d.id = m.merged_id
         where m.workspace_id = $1 and m.entity = $2 and m.undone_at is null
           and m.merged_at >= statement_timestamp() - interval '${undoDays} days'
         order by m.merged_at desc, m.id limit 20`,
        [request.params.workspaceId, entity],
      );
      return { items: result.rows };
    }),
  );
  app.post<{ Params: P }>(`${base}/duplicates/check`, async (request) =>
    access(request, request.params.workspaceId, async (client) => ({
      items: await checkDuplicates(
        client,
        request.params.workspaceId,
        checkSchema.parse(request.body),
      ),
    })),
  );
  app.post<{ Params: P }>(`${base}/duplicates/merge`, async (request) =>
    access(request, request.params.workspaceId, (client, member) =>
      runMerge(
        client,
        request.params.workspaceId,
        member.userId,
        mergeSchema.parse(request.body),
      ),
    ),
  );
  app.post<{ Params: P & { mergeId: string } }>(
    `${base}/merges/:mergeId/undo`,
    async (request) =>
      access(request, request.params.workspaceId, (client, member) =>
        undoMerge(
          client,
          request.params.workspaceId,
          member.userId,
          z.uuid().parse(request.params.mergeId),
        ),
      ),
  );
}
