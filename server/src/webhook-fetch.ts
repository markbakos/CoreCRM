import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";

// Webhook addresses are typed in by workspace admins, so the server must never be usable to reach its own network.
// The name is resolved once, every address is checked, and the connection is made to exactly those addresses.

const blocked = new net.BlockList();
for (const [net4, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  blocked.addSubnet(net4, bits, "ipv4");
for (const [net6, bits] of [
  ["::", 128],
  ["::1", 128],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
  ["2001:db8::", 32],
  ["64:ff9b::", 96],
  ["100::", 64],
] as const)
  blocked.addSubnet(net6, bits, "ipv6");

/** True for an address on the public internet. IPv4 written inside IPv6 is judged as the IPv4 it is. */
export function isPublicAddress(address: string) {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
  const ip = mapped ?? address;
  const type = net.isIP(ip);
  if (!type) return false;
  // ::ffff:7f00:1 style, written in hex
  const hexMapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(ip);
  if (hexMapped) {
    const high = parseInt(hexMapped[1]!, 16);
    const low = parseInt(hexMapped[2]!, 16);
    return isPublicAddress(
      `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`,
    );
  }
  return !blocked.check(ip, type === 4 ? "ipv4" : "ipv6");
}

export type TargetCheck =
  { ok: true; url: URL } | { ok: false; reason: string };

/** What can be judged from the address alone, before any lookup. */
export function checkTarget(text: string, allowPrivate: boolean): TargetCheck {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { ok: false, reason: "Enter a full web address." };
  }
  if (url.protocol !== "https:" && !(allowPrivate && url.protocol === "http:"))
    return { ok: false, reason: "The address must start with https://." };
  if (url.username || url.password)
    return {
      ok: false,
      reason: "Leave the user name and password out of the address.",
    };
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!allowPrivate) {
    if (net.isIP(host) && !isPublicAddress(host))
      return { ok: false, reason: "That address is on a private network." };
    if (
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host.endsWith(".internal") ||
      host.endsWith(".local")
    )
      return { ok: false, reason: "That address is on a private network." };
  }
  return { ok: true, url };
}

export type SendResult = { status: number };

/** POSTs a body and returns the status. No redirects are followed and the answer is not read. */
export function postJson(
  target: URL,
  body: string,
  headers: Record<string, string>,
  {
    allowPrivate,
    timeoutMs = 10_000,
  }: { allowPrivate: boolean; timeoutMs?: number },
) {
  const lookup: net.LookupFunction = (hostname, options, callback) => {
    dns.lookup(hostname, { all: true, verbatim: true }, (error, found) => {
      if (error) return callback(error, "", 4);
      if (!found.length)
        return callback(new Error("The name did not resolve."), "", 4);
      if (
        !allowPrivate &&
        found.some((entry) => !isPublicAddress(entry.address))
      )
        return callback(
          new Error("That address is on a private network."),
          "",
          4,
        );
      if (options.all)
        return (
          callback as unknown as (e: null, a: dns.LookupAddress[]) => void
        )(null, found);
      callback(null, found[0]!.address, found[0]!.family);
    });
  };
  return new Promise<SendResult>((resolve, reject) => {
    const host = target.hostname.replace(/^\[|\]$/g, "");
    if (!allowPrivate && net.isIP(host) && !isPublicAddress(host))
      return reject(new Error("That address is on a private network."));
    const lib = target.protocol === "https:" ? https : http;
    const request = lib.request(
      target,
      {
        method: "POST",
        lookup,
        headers: { ...headers, "content-length": Buffer.byteLength(body) },
        timeout: timeoutMs,
      },
      (response) => {
        response.resume();
        resolve({ status: response.statusCode ?? 0 });
        response.destroy();
      },
    );
    request.on("timeout", () =>
      request.destroy(new Error("The receiver took too long to answer.")),
    );
    request.on("error", (error) => reject(error));
    request.end(body);
  });
}
