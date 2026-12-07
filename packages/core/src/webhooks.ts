// Outbound webhooks with SSRF protection: HTTPS only, public addresses only, the validated
// address is pinned for the connection, and redirects are never followed.
import { createHmac } from "node:crypto";
import { lookup } from "node:dns/promises";
import https from "node:https";
import { BlockList, isIP } from "node:net";

const blocked = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) {
  blocked.addSubnet(address, prefix, "ipv4");
}
for (const [address, prefix] of [
  ["::", 128], ["::1", 128], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["64:ff9b::", 96], ["2001:db8::", 32], ["2002::", 16],
] as const) {
  blocked.addSubnet(address, prefix, "ipv6");
}

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (!family) return false;
  if (family === 6) {
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
    if (mapped) return isPublicAddress(mapped[1]);
    if (/^::ffff:/i.test(address)) return false;
  }
  return !blocked.check(address, family === 4 ? "ipv4" : "ipv6");
}

export type WebhookType = "discord" | "generic";

export function parseWebhookUrl(raw: string, type: WebhookType): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Enter a full https:// URL.");
  }
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("Webhooks must use https without credentials.");
  if (url.port && url.port !== "443") throw new Error("Webhooks must use the default HTTPS port.");
  if (type === "discord") {
    const host = url.hostname.toLowerCase();
    if (!["discord.com", "discordapp.com"].includes(host) || !url.pathname.startsWith("/api/webhooks/")) {
      throw new Error("Use a Discord channel webhook URL.");
    }
  }
  const literal = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(literal) && !isPublicAddress(literal)) throw new Error("That address is not publicly routable.");
  if (/^(localhost|.*\.(local|internal|localhost))$/i.test(url.hostname)) throw new Error("That address is not publicly routable.");
  return url;
}

export type Resolver = (hostname: string) => Promise<{ address: string; family: number }[]>;
const defaultResolver: Resolver = (hostname) => lookup(hostname, { all: true });

export async function resolvePublic(hostname: string, resolver: Resolver = defaultResolver) {
  const literal = hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(literal) ? [{ address: literal, family: isIP(literal) }] : await resolver(literal);
  if (!addresses.length || !addresses.every((a) => isPublicAddress(a.address))) {
    throw new Error("The destination resolves to a non-public address.");
  }
  return addresses[0];
}

export function signPayload(secret: string, timestamp: number, body: string): string {
  return `t=${timestamp},v1=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;
}

export interface DeliveryRequest {
  url: string;
  type: WebhookType;
  secret: string | null;
  eventId: string;
  body: string;
}

export async function postWebhook(request: DeliveryRequest, resolver?: Resolver): Promise<number> {
  const url = parseWebhookUrl(request.url, request.type);
  const target = await resolvePublic(url.hostname, resolver);
  const timestamp = Math.floor(Date.now() / 1000);
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "content-length": String(Buffer.byteLength(request.body)),
    "user-agent": "OpenCall-Webhooks/1",
    "x-opencall-event-id": request.eventId,
  };
  if (request.secret) headers["x-opencall-signature"] = signPayload(request.secret, timestamp, request.body);
  return new Promise((resolve, reject) => {
    const req = https.request(
      url,
      {
        method: "POST",
        headers,
        timeout: 8000,
        // Connect only to the address that passed validation, which defeats DNS rebinding.
        lookup: (_host, options, callback) => {
          const cb = callback as unknown as (err: null, address: unknown, family?: number) => void;
          if ((options as { all?: boolean }).all) cb(null, [target]);
          else cb(null, target.address, target.family);
        },
      },
      (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      },
    );
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    req.end(request.body);
  });
}
