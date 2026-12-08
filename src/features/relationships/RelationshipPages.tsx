import { Building2, Users } from "lucide-react";
import { useState } from "react";
import { Avatar } from "../../shared/ui/Avatar";
import { Button } from "../../shared/ui/Button";
import { RecordList } from "../../shared/ui/RecordList";
import { CompanyEditor } from "./CompanyEditor";
import { ContactEditor } from "./ContactEditor";
import type { Company, Contact } from "./model";
type DealLink = {
  id: string;
  title: string;
  companyId: string | null;
  contactId: string | null;
};
type Props = {
  companies: readonly Company[];
  contacts: readonly Contact[];
  deals: readonly DealLink[];
  error: string | null;
  onClearMutationError: () => void;
  onOpenDeal: (id: string) => void;
};
function LinkedDeals({
  deals,
  onOpenDeal,
}: {
  deals: readonly DealLink[];
  onOpenDeal: (id: string) => void;
}) {
  return (
    <section className="record-related">
      <h3>Linked deals</h3>
      {deals.length ? (
        <ul>
          {deals.map((deal) => (
            <li key={deal.id}>
              <Button variant="text" onClick={() => onOpenDeal(deal.id)}>
                {deal.title}
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p>No linked deals yet. Select this record in a deal to connect it.</p>
      )}
    </section>
  );
}
export function CompaniesPage({
  companies,
  contacts,
  deals,
  error,
  onClearMutationError,
  onSaveCompany,
  onOpenDeal,
}: Props & { onSaveCompany: (company: Company) => boolean }) {
  const [editing, setEditing] = useState<Company | null>(null);
  const contactCounts = new Map<string, number>();
  const dealCounts = new Map<string, number>();
  for (const contact of contacts)
    if (contact.companyId)
      contactCounts.set(
        contact.companyId,
        (contactCounts.get(contact.companyId) ?? 0) + 1,
      );
  for (const deal of deals)
    if (deal.companyId)
      dealCounts.set(deal.companyId, (dealCounts.get(deal.companyId) ?? 0) + 1);
  return (
    <>
      <RecordList
        title="Companies"
        icon={<Building2 size={18} aria-hidden="true" />}
        createLabel="New company"
        onCreate={() => {
          onClearMutationError();
          setEditing({
            id: crypto.randomUUID(),
            name: "",
            domain: "",
            industry: "",
            notes: "",
            archivedAt: null,
          });
        }}
        items={companies}
        getId={(item) => item.id}
        getSearchText={(item) => `${item.name} ${item.domain} ${item.industry}`}
        isArchived={(item) => !!item.archivedAt}
        compare={(a, b) =>
          a.name.localeCompare(b.name) || a.id.localeCompare(b.id)
        }
        columns={[
          {
            id: "name",
            header: "Company",
            render: (item) => (
              <Button
                variant="text"
                onClick={() => {
                  onClearMutationError();
                  setEditing(item);
                }}
              >
                <Avatar
                  name={item.name}
                  variant="organization"
                  aria-hidden="true"
                />
                {item.name}
              </Button>
            ),
          },
          {
            id: "domain",
            header: "Domain",
            render: (item) => item.domain || "—",
          },
          {
            id: "industry",
            header: "Industry",
            render: (item) => item.industry || "—",
          },
          {
            id: "contacts",
            header: "Contacts",
            render: (item) => contactCounts.get(item.id) ?? 0,
          },
          {
            id: "deals",
            header: "Deals",
            render: (item) => dealCounts.get(item.id) ?? 0,
          },
          {
            id: "status",
            header: "Status",
            render: (item) => (item.archivedAt ? "Archived" : "Active"),
          },
        ]}
      />
      {editing && (
        <CompanyEditor
          key={editing.id}
          company={editing}
          companies={companies}
          relatedContacts={contactCounts.get(editing.id) ?? 0}
          relatedDeals={dealCounts.get(editing.id) ?? 0}
          error={error}
          onSave={onSaveCompany}
          onClose={() => {
            onClearMutationError();
            setEditing(null);
          }}
        >
          <LinkedDeals
            deals={deals.filter((deal) => deal.companyId === editing.id)}
            onOpenDeal={(id) => {
              setEditing(null);
              onOpenDeal(id);
            }}
          />
        </CompanyEditor>
      )}
    </>
  );
}
export function ContactsPage({
  companies,
  contacts,
  deals,
  error,
  onClearMutationError,
  onSaveContact,
  onOpenDeal,
}: Props & { onSaveContact: (contact: Contact) => boolean }) {
  const [editing, setEditing] = useState<Contact | null>(null);
  const companyById = new Map(
    companies.map((company) => [company.id, company.name]),
  );
  const dealCounts = new Map<string, number>();
  for (const deal of deals)
    if (deal.contactId)
      dealCounts.set(deal.contactId, (dealCounts.get(deal.contactId) ?? 0) + 1);
  return (
    <>
      <RecordList
        title="Contacts"
        icon={<Users size={18} aria-hidden="true" />}
        createLabel="New contact"
        onCreate={() => {
          onClearMutationError();
          setEditing({
            id: crypto.randomUUID(),
            name: "",
            email: "",
            phone: "",
            jobTitle: "",
            companyId: null,
            notes: "",
            archivedAt: null,
          });
        }}
        items={contacts}
        getId={(item) => item.id}
        getSearchText={(item) =>
          `${item.name} ${item.email} ${item.jobTitle} ${item.companyId ? (companyById.get(item.companyId) ?? "") : ""}`
        }
        isArchived={(item) => !!item.archivedAt}
        compare={(a, b) =>
          a.name.localeCompare(b.name) || a.id.localeCompare(b.id)
        }
        columns={[
          {
            id: "name",
            header: "Contact",
            render: (item) => (
              <Button
                variant="text"
                onClick={() => {
                  onClearMutationError();
                  setEditing(item);
                }}
              >
                <Avatar name={item.name} aria-hidden="true" />
                {item.name}
              </Button>
            ),
          },
          {
            id: "company",
            header: "Company",
            render: (item) =>
              item.companyId ? companyById.get(item.companyId) : "—",
          },
          { id: "email", header: "Email", render: (item) => item.email || "—" },
          {
            id: "jobTitle",
            header: "Job title",
            render: (item) => item.jobTitle || "—",
          },
          {
            id: "deals",
            header: "Deals",
            render: (item) => dealCounts.get(item.id) ?? 0,
          },
          {
            id: "status",
            header: "Status",
            render: (item) => (item.archivedAt ? "Archived" : "Active"),
          },
        ]}
      />
      {editing && (
        <ContactEditor
          key={editing.id}
          contact={editing}
          contacts={contacts}
          companies={companies}
          relatedDeals={dealCounts.get(editing.id) ?? 0}
          error={error}
          onSave={onSaveContact}
          onClose={() => {
            onClearMutationError();
            setEditing(null);
          }}
        >
          <LinkedDeals
            deals={deals.filter((deal) => deal.contactId === editing.id)}
            onOpenDeal={(id) => {
              setEditing(null);
              onOpenDeal(id);
            }}
          />
        </ContactEditor>
      )}
    </>
  );
}
