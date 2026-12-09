// The browser-only build keeps everything on this device and has no accounts or teammates.
export const isLocalMode = import.meta.env.MODE === "browser";
