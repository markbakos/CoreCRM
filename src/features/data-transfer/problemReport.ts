import type { ImportReport } from "./api";

const cell = (value: string) =>
  /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;

// A small CSV the person can fix and import again: the original columns plus why each row was held back.
export function buildProblemReport(
  header: readonly string[],
  rows: readonly (readonly string[])[],
  report: ImportReport,
) {
  const lines = [[...header, "Problem"].map(cell).join(",")];
  for (const item of report.rows) {
    if (item.status === "create") continue;
    const source = rows[item.index] ?? [];
    lines.push(
      [...header.map((_, index) => source[index] ?? ""), item.reason]
        .map(cell)
        .join(","),
    );
  }
  return `﻿${lines.join("\r\n")}\r\n`;
}
