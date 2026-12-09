export type ParsedCsv = { header: string[]; rows: string[][] };

const delimiters = [",", ";", "\t"] as const;

function detectDelimiter(firstLine: string) {
  let best: string = ",";
  let bestCount = 0;
  for (const delimiter of delimiters) {
    // Only count delimiters outside quotes.
    let inQuotes = false;
    let count = 0;
    for (const char of firstLine) {
      if (char === '"') inQuotes = !inQuotes;
      else if (!inQuotes && char === delimiter) count++;
    }
    if (count > bestCount) {
      best = delimiter;
      bestCount = count;
    }
  }
  return best;
}

// Reads RFC 4180 style CSV: quoted fields, doubled quotes, line breaks inside
// quotes, CRLF or LF, a leading byte order mark, and comma, semicolon or tab
// separators. Fully blank lines are dropped. Throws on an unterminated quote.
export function parseCsv(input: string): ParsedCsv {
  const text = input.replace(/^﻿/, "");
  const delimiter = detectDelimiter(text.split(/\r\n|\n|\r/, 1)[0] ?? "");
  const records: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let wasQuoted = false;
  const endField = () => {
    row.push(field);
    field = "";
    wasQuoted = false;
  };
  const endRow = () => {
    endField();
    if (row.some((cell) => cell !== "")) records.push(row);
    row = [];
  };
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (inQuotes) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index++;
        } else inQuotes = false;
      } else field += char;
    } else if (char === '"' && field === "" && !wasQuoted) {
      inQuotes = true;
      wasQuoted = true;
    } else if (char === delimiter) endField();
    else if (char === "\r") {
      if (text[index + 1] === "\n") index++;
      endRow();
    } else if (char === "\n") endRow();
    else field += char;
  }
  if (inQuotes) throw new Error("A quoted value is never closed.");
  if (field !== "" || row.length > 0) endRow();
  const [header = [], ...rows] = records;
  return { header: header.map((cell) => cell.trim()), rows };
}
