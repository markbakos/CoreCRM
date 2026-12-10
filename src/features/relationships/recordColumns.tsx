import { Avatar } from "../../shared/ui/Avatar";
import { Button } from "../../shared/ui/Button";
import { Chip } from "../../shared/ui/Chip";
import { formatCustomValue, type CustomField, type MemberRef } from "../fields";
import type { QueryField } from "../views";
import type { CompanyRecord, ContactRecord } from "./api";

type Row = CompanyRecord | ContactRecord;
export type RecordColumn = {
  id: string;
  header: string;
  sortKey?: string;
  render: (item: Row) => React.ReactNode;
};
export type Resource = "companies" | "contacts";

const text = (value: string | null | undefined) => value || "—";
const isCompany = (item: Row): item is CompanyRecord => "domain" in item;

function tagChips(item: Row) {
  return item.tags.length ? (
    <>
      {item.tags.map((tag) => (
        <Chip key={tag.id}>{tag.name}</Chip>
      ))}
    </>
  ) : (
    "—"
  );
}

/** The columns a person can switch on for this kind of list, built-in ones first and custom fields after. */
export function optionalColumns(
  resource: Resource,
  fields: readonly CustomField[],
  members: readonly MemberRef[],
  queryFields: readonly QueryField[],
): RecordColumn[] {
  const sortable = (key: string) =>
    queryFields.find((field) => field.key === key)?.sortable ? key : undefined;
  const builtIn: RecordColumn[] =
    resource === "companies"
      ? [
          {
            id: "domain",
            header: "Domain",
            sortKey: sortable("domain"),
            render: (item) => text(isCompany(item) ? item.domain : null),
          },
          {
            id: "industry",
            header: "Industry",
            sortKey: sortable("industry"),
            render: (item) => text(isCompany(item) ? item.industry : null),
          },
        ]
      : [
          {
            id: "company",
            header: "Company",
            render: (item) => text(isCompany(item) ? null : item.companyName),
          },
          {
            id: "email",
            header: "Email",
            sortKey: sortable("email"),
            render: (item) => text(isCompany(item) ? null : item.email),
          },
          {
            id: "jobTitle",
            header: "Job title",
            sortKey: sortable("jobTitle"),
            render: (item) => text(isCompany(item) ? null : item.jobTitle),
          },
          {
            id: "phone",
            header: "Phone",
            sortKey: sortable("phone"),
            render: (item) => text(isCompany(item) ? null : item.phone),
          },
        ];
  return [
    ...builtIn,
    { id: "tags", header: "Tags", render: tagChips },
    ...fields
      .filter((field) => !field.archivedAt)
      .map<RecordColumn>((field) => ({
        id: `custom.${field.key}`,
        header: field.label,
        sortKey: sortable(`custom.${field.key}`),
        render: (item) =>
          text(formatCustomValue(field, item.custom[field.key], { members })),
      })),
  ];
}

/** What a list shows before anyone chooses columns: the built-in basics and any pinned fields. */
export function defaultColumnIds(
  resource: Resource,
  fields: readonly CustomField[],
) {
  return [
    ...(resource === "companies"
      ? ["domain", "industry"]
      : ["company", "email", "jobTitle"]),
    ...fields
      .filter((field) => field.pinned && !field.archivedAt)
      .map((field) => `custom.${field.key}`),
  ];
}

type NameColumnOptions = { resource: Resource; onOpen: (item: Row) => void };

export function nameColumn({
  resource,
  onOpen,
}: NameColumnOptions): RecordColumn {
  return {
    id: "name",
    header: resource === "companies" ? "Company" : "Contact",
    sortKey: "name",
    render: (item) => (
      <Button variant="text" onClick={() => onOpen(item)}>
        <Avatar
          name={item.name}
          variant={isCompany(item) ? "organization" : "person"}
          aria-hidden="true"
        />
        {item.name}
      </Button>
    ),
  };
}

export const statusColumn: RecordColumn = {
  id: "status",
  header: "Status",
  render: (item) => (item.archivedAt ? "Archived" : "Active"),
};

export const contactCountColumn: RecordColumn = {
  id: "contacts",
  header: "Contacts",
  render: (item) => (isCompany(item) ? item.contactCount : 0),
};
