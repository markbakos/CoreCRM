import { startApiFixture } from "./api-fixture.mjs";

// Not part of the test suite: times typical list queries on a large workspace.
const rows = Number(process.env.BENCH_ROWS ?? 100000);
const fx = await startApiFixture("bench");
try {
  const { ok, admin, W } = fx;
  await ok(
    "POST",
    "custom-fields",
    {
      entity: "company",
      label: "Segment",
      type: "choice",
      options: {
        choices: [{ label: "SMB" }, { label: "Enterprise" }, { label: "Mid" }],
      },
    },
    "owner",
    201,
  );
  await ok(
    "POST",
    "custom-fields",
    {
      entity: "company",
      label: "Seats",
      type: "number",
      options: { decimals: 0 },
    },
    "owner",
    201,
  );
  await admin.query(
    `insert into public.companies (workspace_id, name, domain, industry, custom)
     select $1, 'Company ' || g, 'c' || g || '.test', (array['Software','Retail','Health'])[1 + g % 3],
       jsonb_build_object('segment', (array['smb','enterprise','mid'])[1 + g % 3], 'seats', g % 1000)
     from generate_series(1, $2) g`,
    [W, rows],
  );
  await admin.query("analyze public.companies");
  const time = async (label, body) => {
    const start = performance.now();
    const result = await ok("POST", "query/company", body);
    console.log(
      label.padEnd(36),
      `${Math.round(performance.now() - start)} ms`,
      `(${result.total} rows)`,
    );
  };
  console.log(`${rows} companies`);
  await time("no filter, name sort", { sort: [{ field: "name", dir: "asc" }] });
  await time("search 'company 4242'", { q: "company 4242" });
  await time("choice equals", {
    filter: { field: "custom.segment", op: "is", value: "smb" },
  });
  await time("number range + sort", {
    filter: { field: "custom.seats", op: "between", value: [100, 200] },
    sort: [{ field: "custom.seats", dir: "desc" }],
  });
  await time("industry contains + choice", {
    filter: {
      op: "and",
      items: [
        { field: "industry", op: "contains", value: "soft" },
        { field: "custom.segment", op: "is", value: "enterprise" },
      ],
    },
  });
  await time("deep page (offset 50000)", {
    after: Buffer.from(JSON.stringify({ o: 50000 })).toString("base64url"),
    sort: [{ field: "name", dir: "asc" }],
  });
} finally {
  await fx.close();
}
