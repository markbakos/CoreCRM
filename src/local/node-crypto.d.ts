// The server routes reused in the browser import these from node:crypto; vite maps them to ./crypto-shim.
declare module "node:crypto" {
  export function createHash(algorithm: "sha256"): {
    update(data: string): ReturnType<typeof createHash>;
    digest(encoding: "hex"): string;
  };
  export function randomUUID(): string;
}
