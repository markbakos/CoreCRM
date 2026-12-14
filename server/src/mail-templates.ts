const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** A plain, readable email with one optional button. All text is escaped; links are only ever built by the server. */
export function renderMail({
  heading,
  paragraphs,
  button,
  footer,
}: {
  heading: string;
  paragraphs: string[];
  button?: { label: string; url: string };
  footer?: string;
}) {
  const text = [
    heading,
    "",
    ...paragraphs.flatMap((p) => [p, ""]),
    ...(button ? [`${button.label}: ${button.url}`, ""] : []),
    ...(footer ? [footer] : []),
  ]
    .join("\n")
    .trim();
  const html = `<!doctype html><html><body style="font-family:system-ui,sans-serif;color:#1f2937;line-height:1.5;max-width:32rem;margin:0 auto;padding:1.5rem">
<h1 style="font-size:1.25rem">${escapeHtml(heading)}</h1>
${paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join("\n")}
${button ? `<p><a href="${escapeHtml(button.url)}" style="display:inline-block;background:#2563eb;color:#fff;padding:.6rem 1rem;border-radius:.4rem;text-decoration:none">${escapeHtml(button.label)}</a></p><p style="font-size:.85rem;color:#6b7280">Or open this address: ${escapeHtml(button.url)}</p>` : ""}
${footer ? `<p style="font-size:.85rem;color:#6b7280">${escapeHtml(footer)}</p>` : ""}
</body></html>`;
  return { text, html };
}
