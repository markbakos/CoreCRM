import { describe, expect, it } from "vitest";
import { renderIcs } from "./ics.js";

const now = new Date("2026-12-11T10:00:00Z");

describe("renderIcs", () => {
  it("writes all-day and timed events", () => {
    const text = renderIcs(
      "Sam",
      [
        { uid: "a@x", title: "Ring Ann", start: "2026-12-31" },
        {
          uid: "b@x",
          title: "Meet",
          start: new Date("2026-06-01T07:30:00Z"),
          minutes: 45,
        },
      ],
      now,
    );
    expect(text).toContain("BEGIN:VCALENDAR\r\nVERSION:2.0");
    expect(text).toContain(
      "DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101",
    );
    expect(text).toContain(
      "DTSTART:20260601T073000Z\r\nDTEND:20260601T081500Z",
    );
    expect(text).toContain("DTSTAMP:20261211T100000Z");
    expect(text.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });
  it("escapes text and cannot be made to inject lines", () => {
    const text = renderIcs(
      "x",
      [
        {
          uid: "a@x",
          title: "A, B; C\\D\nEND:VEVENT\r\nBEGIN:VEVENT",
          start: "2026-01-01",
        },
      ],
      now,
    );
    expect(text).toContain(
      "SUMMARY:A\\, B\; C\\\\D\\nEND:VEVENT\\nBEGIN:VEVENT",
    );
    expect(text.match(/^BEGIN:VEVENT\r$/gm)).toHaveLength(1);
  });
  it("folds long lines at 75 bytes without splitting characters", () => {
    const text = renderIcs(
      "x",
      [{ uid: "a@x", title: "é".repeat(100), start: "2026-01-01" }],
      now,
    );
    for (const line of text.split("\r\n"))
      expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
    expect(text.replace(/\r\n /g, "")).toContain(`SUMMARY:${"é".repeat(100)}`);
  });
});
