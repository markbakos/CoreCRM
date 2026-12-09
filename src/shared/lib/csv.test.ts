import { describe, expect, it } from "vitest";
import { parseCsv } from "./csv";

describe("parseCsv", () => {
  it("reads a simple file", () => {
    expect(parseCsv("Name,Email\nAnn,a@x.test\nBob,b@x.test\n")).toEqual({
      header: ["Name", "Email"],
      rows: [
        ["Ann", "a@x.test"],
        ["Bob", "b@x.test"],
      ],
    });
  });
  it("handles quotes, doubled quotes, commas and line breaks inside values", () => {
    const parsed = parseCsv(
      'Name,Notes\r\n"Smith, Ann","She said ""hi""\nsecond line"\r\n',
    );
    expect(parsed.rows).toEqual([["Smith, Ann", 'She said "hi"\nsecond line']]);
  });
  it("removes a byte order mark and skips blank lines", () => {
    expect(parseCsv("﻿Name\n\nAnn\n\n").rows).toEqual([["Ann"]]);
  });
  it("detects semicolon and tab separators", () => {
    expect(parseCsv("Name;Email\nAnn;a@x.test").rows).toEqual([
      ["Ann", "a@x.test"],
    ]);
    expect(parseCsv("Name\tEmail\nAnn\ta@x.test").rows).toEqual([
      ["Ann", "a@x.test"],
    ]);
  });
  it("keeps empty cells and a last row without a line break", () => {
    expect(parseCsv("A,B,C\n1,,3\n4,5,").rows).toEqual([
      ["1", "", "3"],
      ["4", "5", ""],
    ]);
  });
  it("does not treat delimiters inside quoted headers as separators", () => {
    expect(parseCsv('"Last, First";Email\nx;y').header).toEqual([
      "Last, First",
      "Email",
    ]);
  });
  it("rejects an unterminated quote", () => {
    expect(() => parseCsv('Name\n"Ann')).toThrow();
  });
});
