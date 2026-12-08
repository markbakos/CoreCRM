import { seedDeals } from "../pipeline";
import type { Workspace } from "./model";
export function createEvaluationWorkspace(): Workspace {
  const companies = seedDeals.map((deal, index) => ({
    id: `10000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    name: deal.company,
    domain: "",
    industry: "",
    notes: "",
    archivedAt: null,
  }));
  const contacts = seedDeals.map((deal, index) => ({
    id: `20000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    name: deal.contact,
    email: "",
    phone: "",
    jobTitle: "",
    companyId: companies[index]?.id ?? null,
    notes: "",
    archivedAt: null,
  }));
  return {
    version: 2,
    companies,
    contacts,
    deals: seedDeals.map((deal, index) => ({
      ...deal,
      companyId: companies[index]?.id ?? null,
      contactId: contacts[index]?.id ?? null,
    })),
  };
}
