/** Puts text on the clipboard. False when the browser refuses (for example on an insecure page), so the caller can say so. */
export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
