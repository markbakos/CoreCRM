import { describe, expect, it } from "vitest";
import { applyMapping, autoMap, missingRequired } from "./mapping";

describe("autoMap", () => {
  it("matches common header spellings for contacts", () => {
    const mapping = autoMap("contacts", [
      "Full Name",
      "E-mail Address",
      "Mobile",
      "Job Title",
      "Organisation",
    ]);
    expect(mapping).toMatchObject({
      name: 0,
      email: 1,
      phone: 2,
      jobTitle: 3,
      company: 4,
      notes: null,
    });
  });
  it("does not use one column twice", () => {
    const mapping = autoMap("companies", ["Company", "Notes"]);
    expect(mapping).toMatchObject({ name: 0, notes: 1 });
  });
  it("leaves unknown headers unmapped and reports a missing name", () => {
    const mapping = autoMap("contacts", ["First name", "Last name"]);
    expect(mapping.name).toBeNull();
    expect(
      missingRequired("contacts", mapping).map((spec) => spec.key),
    ).toEqual(["name"]);
  });
});

describe("applyMapping", () => {
  it("builds server rows and fills unmapped fields with empty text", () => {
    const rows = applyMapping("contacts", [["Ann", "a@x.test", "Acme"]], {
      name: 0,
      email: 1,
      company: 2,
    });
    expect(rows).toEqual([
      {
        name: "Ann",
        email: "a@x.test",
        phone: "",
        jobTitle: "",
        notes: "",
        companyName: "Acme",
        emails: [],
        phones: [],
        custom: {},
      },
    ]);
  });
  it("tolerates short rows", () => {
    expect(
      applyMapping("companies", [["Acme"]], { name: 0, domain: 1 })[0],
    ).toMatchObject({
      name: "Acme",
      domain: "",
    });
  });
});
