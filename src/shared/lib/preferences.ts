// Choices that belong to this browser, not to the workspace.
const landingKey = "corecrm:landing";
export type Landing = "home" | "pipeline";

export function getLanding(): Landing {
  try {
    return localStorage.getItem(landingKey) === "pipeline"
      ? "pipeline"
      : "home";
  } catch {
    return "home";
  }
}

export function setLanding(value: Landing) {
  try {
    localStorage.setItem(landingKey, value);
  } catch {
    // Private browsing may refuse storage; the default then applies.
  }
}
