import { lookup as dnsLookup } from "node:dns";
import { BlockList, isIP } from "node:net";
import { Agent, fetch as undiciFetch } from "undici";

/**
 * The only way DeltaPro calls an address a customer typed in. Without this, an admin could point a
 * webhook at our own network (cloud metadata, databases, localhost) and read the answer.
 *  - HTTPS on port 443, no credentials in the URL, no redirects.
 *  - Every address the name resolves to must be public, and the connection uses exactly the
 *    addresses that were checked, so a name can't change its answer in between.
 */
const blocked = new BlockList();
for (const [net, bits] of [
    ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
    ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(net, bits, "ipv4");
// Inside the public range but tunnels to, or stands for, something else.
for (const [net, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) blocked.addSubnet(net, bits, "ipv6");
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");

export function isPublicAddress(address: string): boolean {
    const ip = address.replace(/^\[|\]$/g, "").split("%")[0];
    const v = isIP(ip);
    if (v === 4) return !blocked.check(ip, "ipv4");
    return v === 6 && globalV6.check(ip, "ipv6") && !blocked.check(ip, "ipv6");
}

export class BlockedUrlError extends Error {}

/** Checks everything that can be known from the text. Used when saving a setting and again before each call. */
export function checkUrl(value: string): URL {
    let url: URL;
    try { url = new URL(value); } catch { throw new BlockedUrlError("Enter a full https:// address."); }
    if (url.protocol !== "https:") throw new BlockedUrlError("The address must start with https://.");
    if (url.username || url.password) throw new BlockedUrlError("Don't put a user name or password in the address.");
    if (url.port && url.port !== "443") throw new BlockedUrlError("Only the standard https port is allowed.");
    const host = url.hostname.toLowerCase().replace(/\.$/, "");
    const literal = host.replace(/^\[|\]$/g, "");
    if (isIP(literal) ? !isPublicAddress(literal) : !host.includes(".") || /(^|\.)(localhost|local|internal|intranet|lan|home|corp|arpa)$/.test(host)) {
        throw new BlockedUrlError("That address isn't on the public internet.");
    }
    return url;
}

type LookupCallback = (err: Error | null, address?: unknown, family?: number) => void;
export function publicLookup(hostname: string, options: { all?: boolean }, callback: LookupCallback, resolve: typeof dnsLookup = dnsLookup) {
    resolve(hostname, { all: true }, (err, found) => {
        if (err) return callback(err);
        // One private answer among public ones is enough to refuse.
        if (!found.length || found.some(a => !isPublicAddress(a.address))) return callback(new BlockedUrlError("That address isn't on the public internet."));
        if (options.all) callback(null, found);
        else callback(null, found[0].address, found[0].family);
    });
}

const agent = new Agent({ connect: { lookup: publicLookup as never, timeout: 10_000 }, maxResponseSize: 5 * 1024 * 1024 });

export async function safeFetch(url: string, init: RequestInit = {}): Promise<Response> {
    const target = checkUrl(url);
    try {
        return (await undiciFetch(target, { ...(init as object), redirect: "manual", dispatcher: agent })) as unknown as Response;
    } catch (e) {
        const cause = (e as { cause?: unknown }).cause;
        throw cause instanceof BlockedUrlError ? cause : e;
    }
}
