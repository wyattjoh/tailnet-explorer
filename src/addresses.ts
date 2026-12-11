/**
 * Whether an IP address lies in a prefix (`100.64.0.0/10`, `fd7a::/48`) or
 * equals a bare address. IPv4 and IPv6 never match each other; anything
 * unparsable matches nothing.
 */
export const inPrefix = (ip: string, prefix: string): boolean => {
  const [base = "", bits] = prefix.split("/");
  const a = toBits(ip);
  const b = toBits(base);
  if (!a || !b || a.length !== b.length) return false;
  const length = bits === undefined ? a.length : Number(bits);
  if (!Number.isInteger(length) || length < 0 || length > a.length)
    return false;
  return a.slice(0, length) === b.slice(0, length);
};

/** Whether a string is an IPv4 or IPv6 address or prefix. */
export const isAddress = (text: string): boolean =>
  toBits(text.split("/")[0] ?? "") !== undefined;

const toBits = (ip: string): string | undefined =>
  ip.includes(":") ? v6Bits(ip) : v4Bits(ip);

const v4Bits = (ip: string): string | undefined => {
  const parts = ip.split(".");
  if (parts.length !== 4) return undefined;
  const octets = parts.map((part) =>
    /^\d{1,3}$/.test(part) ? Number(part) : NaN,
  );
  if (octets.some((n) => !(n >= 0 && n <= 255))) return undefined;
  return octets.map((n) => n.toString(2).padStart(8, "0")).join("");
};

const v6Bits = (ip: string): string | undefined => {
  const halves = ip.toLowerCase().split("::");
  if (halves.length > 2) return undefined;
  const groups = (text: string | undefined) => (text ? text.split(":") : []);
  const head = groups(halves[0]);
  const tail = groups(halves[1]);
  const fill = 8 - head.length - tail.length;
  if (halves.length === 1 ? fill !== 0 : fill < 1) return undefined;
  const all = [...head, ...Array<string>(Math.max(0, fill)).fill("0"), ...tail];
  if (all.some((group) => !/^[0-9a-f]{1,4}$/.test(group))) return undefined;
  return all
    .map((group) => parseInt(group, 16).toString(2).padStart(16, "0"))
    .join("");
};
