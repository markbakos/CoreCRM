import { describe, expect, it } from "vitest";
import { buildProblemReport } from "./problemReport";

describe("buildProblemReport", () => {
  it("lists only rows that were held back, with the reason", () => {
    const csv = buildProblemReport(
      ["Name", "Email"],
      [
        ["Ann", "a@x.test"],
        ["Bob", "bad"],
        ["Cy, Jr", "c@x.test"],
      ],
      {
        rows: [
          { index: 0, status: "create" },
          {
            index: 1,
            status: "invalid",
            reason: "Email address is not valid.",
          },
          { index: 2, status: "duplicate", reason: "Already exists." },
        ],
        create: 1,
        update: 0,
        duplicate: 1,
        invalid: 1,
        missing: 0,
        created: 0,
        updated: 0,
      },
    );
    expect(csv).toBe(
      '﻿Name,Email,Problem\r\nBob,bad,Email address is not valid.\r\n"Cy, Jr",c@x.test,Already exists.\r\n',
    );
  });
});
