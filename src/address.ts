import { isIPv4, isIPv6 } from "node:net";

/**
 * What counts as one network address. A home or server with IPv6 usually has 2^64 addresses to
 * choose from, so only their shared first half counts.
 */
export function networkOf(address: string | undefined): string {
  const plain = (address ?? "").replace(/%.*$/, "").replace(/^::ffff:(?=\d+\.)/i, "");
  if (isIPv4(plain)) return plain;
  if (!isIPv6(plain)) return "unknown";
  // URL writes every form of an address in the same way.
  const short = new URL(`http://[${plain}]`).hostname.slice(1, -1);
  const [start = "", end] = short.split("::");
  const groups = start ? start.split(":") : [];
  if (end !== undefined) {
    const last = end ? end.split(":") : [];
    groups.push(...Array(8 - groups.length - last.length).fill("0"), ...last);
  }
  return `${groups.slice(0, 4).join(":")}::/64`;
}
