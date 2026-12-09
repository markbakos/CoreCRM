export type ImportKind = "companies" | "contacts";
export const kindLabel = {
  companies: "companies",
  contacts: "contacts",
} as const;
type FieldKey =
  | "name"
  | "email"
  | "phone"
  | "jobTitle"
  | "company"
  | "domain"
  | "industry"
  | "notes";

type FieldSpec = {
  key: FieldKey;
  label: string;
  required?: boolean;
  // Header names (lowercased, letters and digits only) that map here automatically.
  aliases: string[];
};

export const fieldSpecs: Record<ImportKind, FieldSpec[]> = {
  companies: [
    {
      key: "name",
      label: "Company name",
      required: true,
      aliases: [
        "name",
        "company",
        "companyname",
        "organization",
        "organisation",
        "account",
        "accountname",
      ],
    },
    {
      key: "domain",
      label: "Website",
      aliases: ["website", "domain", "url", "web", "site", "companywebsite"],
    },
    {
      key: "industry",
      label: "Industry",
      aliases: ["industry", "sector", "vertical"],
    },
    {
      key: "notes",
      label: "Notes",
      aliases: ["notes", "note", "description", "comments", "comment"],
    },
  ],
  contacts: [
    {
      key: "name",
      label: "Name",
      required: true,
      aliases: ["name", "fullname", "contact", "contactname", "person"],
    },
    {
      key: "email",
      label: "Email",
      aliases: ["email", "emailaddress", "mail", "workemail", "primaryemail"],
    },
    {
      key: "phone",
      label: "Phone",
      aliases: [
        "phone",
        "phonenumber",
        "mobile",
        "tel",
        "telephone",
        "cell",
        "mobilephone",
        "workphone",
      ],
    },
    {
      key: "jobTitle",
      label: "Job title",
      aliases: ["jobtitle", "title", "role", "position"],
    },
    {
      key: "company",
      label: "Company",
      aliases: [
        "company",
        "companyname",
        "organization",
        "organisation",
        "account",
        "employer",
      ],
    },
    {
      key: "notes",
      label: "Notes",
      aliases: ["notes", "note", "description", "comments", "comment"],
    },
  ],
};

const squash = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");

// Column index for each field, or null. Each column is used at most once, and a
// "First name" + "Last name" pair is not guessed: the person maps it by hand.
export function autoMap(
  kind: ImportKind,
  header: readonly string[],
): Record<string, number | null> {
  const used = new Set<number>();
  const result: Record<string, number | null> = {};
  for (const spec of fieldSpecs[kind]) {
    const index = header.findIndex(
      (title, position) =>
        !used.has(position) && spec.aliases.includes(squash(title)),
    );
    result[spec.key] = index === -1 ? null : index;
    if (index !== -1) used.add(index);
  }
  return result;
}

export type ImportRow = { readonly [field: string]: string | undefined };

// Turns the file rows into the shape the server expects, using the chosen mapping.
export function applyMapping(
  kind: ImportKind,
  rows: readonly (readonly string[])[],
  mapping: Record<string, number | null>,
): ImportRow[] {
  const cell = (row: readonly string[], key: string) => {
    const index = mapping[key];
    return index === null || index === undefined ? "" : (row[index] ?? "");
  };
  return rows.map((row) =>
    kind === "companies"
      ? {
          name: cell(row, "name"),
          domain: cell(row, "domain"),
          industry: cell(row, "industry"),
          notes: cell(row, "notes"),
        }
      : {
          name: cell(row, "name"),
          email: cell(row, "email"),
          phone: cell(row, "phone"),
          jobTitle: cell(row, "jobTitle"),
          notes: cell(row, "notes"),
          companyName: cell(row, "company"),
        },
  );
}

export function missingRequired(
  kind: ImportKind,
  mapping: Record<string, number | null>,
) {
  return fieldSpecs[kind].filter(
    (spec) => spec.required && (mapping[spec.key] ?? null) === null,
  );
}
