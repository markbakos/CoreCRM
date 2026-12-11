// A small iCalendar writer for tasks and deal close dates. Just what calendar apps need to show them.

const escapeText = (text: string) =>
  text
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");

/** Lines are limited to 75 bytes; longer ones continue on the next line after a space. */
function fold(line: string) {
  const bytes = Buffer.from(line);
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let size = 0;
  for (const char of line) {
    const width = Buffer.byteLength(char);
    if (size + width > (parts.length ? 74 : 75)) {
      parts.push(current);
      current = "";
      size = 0;
    }
    current += char;
    size += width;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

const stamp = (date: Date) =>
  date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
const day = (iso: string) => iso.replaceAll("-", "");

export type IcsEvent = {
  uid: string;
  title: string;
  description?: string;
  /** A date (YYYY-MM-DD) for an all-day event, or the moment it starts. */
  start: string | Date;
  /** How long a timed event lasts. */
  minutes?: number;
  done?: boolean;
};

export function renderIcs(name: string, events: IcsEvent[], now = new Date()) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//CoreCRM//Tasks//EN",
    "CALSCALE:GREGORIAN",
    `X-WR-CALNAME:${escapeText(name)}`,
  ];
  for (const event of events) {
    lines.push("BEGIN:VEVENT", `UID:${event.uid}`, `DTSTAMP:${stamp(now)}`);
    if (typeof event.start === "string") {
      const next = new Date(`${event.start}T00:00:00Z`);
      next.setUTCDate(next.getUTCDate() + 1);
      lines.push(
        `DTSTART;VALUE=DATE:${day(event.start)}`,
        `DTEND;VALUE=DATE:${day(next.toISOString().slice(0, 10))}`,
      );
    } else
      lines.push(
        `DTSTART:${stamp(event.start)}`,
        `DTEND:${stamp(new Date(event.start.getTime() + (event.minutes ?? 30) * 60_000))}`,
      );
    lines.push(`SUMMARY:${escapeText(event.title)}`);
    if (event.description)
      lines.push(`DESCRIPTION:${escapeText(event.description)}`);
    if (event.done) lines.push("STATUS:CANCELLED");
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
