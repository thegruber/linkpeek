import { LinkpeekError } from "./errors.js";

const ALLOWED_PROTOCOLS = new Set(["http:", "https:"]);

// Special-use and de facto internal names (RFC 6761, RFC 6762 appendix G,
// RFC 8375, ICANN .internal). Public sites never live under these.
const INTERNAL_NAME_SUFFIXES = [
	"localhost",
	"local",
	"localdomain",
	"internal",
	"intranet",
	"private",
	"corp",
	"home",
	"lan",
	"home.arpa",
];

/**
 * Validate a URL before fetching it: requires `http:` or `https:`, rejects
 * embedded credentials, and blocks private/internal hosts unless
 * `allowPrivateIPs` is true.
 *
 * @throws {LinkpeekError} `INVALID_URL`, `UNSUPPORTED_PROTOCOL`, or
 * `PRIVATE_NETWORK_BLOCKED`.
 */
export function validateUrl(url: string, allowPrivateIPs = false): void {
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		throw new LinkpeekError("INVALID_URL", "Invalid URL");
	}

	if (!ALLOWED_PROTOCOLS.has(parsed.protocol))
		throw new LinkpeekError(
			"UNSUPPORTED_PROTOCOL",
			"Only http and https URLs are supported",
		);

	if (parsed.username || parsed.password)
		throw new LinkpeekError(
			"INVALID_URL",
			"URLs with embedded credentials are not allowed",
		);

	if (!allowPrivateIPs && isPrivateUrlHost(parsed.hostname))
		throw new LinkpeekError(
			"PRIVATE_NETWORK_BLOCKED",
			"URLs pointing to private/internal networks are not allowed",
		);
}

/**
 * True for loopback, private, link-local, reserved and internal hosts.
 * Accepts a URL hostname, a bare IPv6 address or any IPv4 spelling the WHATWG
 * URL parser accepts (`127.1`, `0x7f000001`, `2130706433`, `0177.0.0.1`), and
 * normalises it exactly as `fetch()` would before checking. Single-label names
 * such as `metadata` resolve through local search domains and count as
 * internal. Unparseable hosts return true.
 */
export function isPrivateHost(hostname: string): boolean {
	const raw = hostname.trim();
	const bracketed =
		raw.includes(":") && !raw.startsWith("[") ? `[${raw}]` : raw;
	let host: string;
	try {
		host = new URL(`http://${bracketed}/`).hostname;
	} catch {
		return true;
	}
	return isPrivateUrlHost(host);
}

/** isPrivateHost for a hostname the URL parser already normalised. */
export function isPrivateUrlHost(hostname: string): boolean {
	let end = hostname.length;
	while (end > 0 && hostname.charCodeAt(end - 1) === 46) end--;
	const host = end === hostname.length ? hostname : hostname.slice(0, end);
	if (!host) return true;

	if (host.startsWith("[")) {
		const ipv6Parts = parseIPv6(host.slice(1, -1));
		return ipv6Parts ? isPrivateIPv6(ipv6Parts) : true;
	}

	const ipv4 = parseIPv4(host);
	if (ipv4) return isPrivateIPv4(ipv4);

	if (!host.includes(".")) return true;
	for (const suffix of INTERNAL_NAME_SUFFIXES) {
		if (host === suffix || host.endsWith(`.${suffix}`)) return true;
	}
	return false;
}

/** True when a URL hostname is an IP literal (DNS lookup is not needed). */
export function isIpLiteral(hostname: string): boolean {
	return hostname.startsWith("[") || parseIPv4(hostname) !== null;
}

function parseIPv4(hostname: string): number[] | null {
	const parts = hostname.split(".");
	if (parts.length !== 4) return null;

	const bytes = parts.map((part) => {
		if (!/^\d+$/.test(part)) return Number.NaN;
		const value = Number.parseInt(part, 10);
		return value >= 0 && value <= 255 ? value : Number.NaN;
	});

	return bytes.some(Number.isNaN) ? null : bytes;
}

function isPrivateIPv4([a, b, c, d]: number[]): boolean {
	if (a === 0 || a === 10 || a === 127) return true;
	if (a === 100 && b >= 64 && b <= 127) return true;
	if (a === 169 && b === 254) return true;
	if (a === 172 && b >= 16 && b <= 31) return true;
	if (a === 192 && b === 168) return true;
	if (a === 192 && b === 0 && c === 0) return d !== 9 && d !== 10;
	if (a === 192 && b === 0 && c === 2) return true;
	if (a === 192 && b === 88 && c === 99) return true;
	if (a === 198 && (b === 18 || b === 19)) return true;
	if (a === 198 && b === 51 && c === 100) return true;
	if (a === 203 && b === 0 && c === 113) return true;
	if (a >= 224) return true;
	return false;
}

function parseIPv6(hostname: string): number[] | null {
	if (!hostname.includes(":")) return null;
	const host = hostname.split("%", 1)[0];
	const doubleColonParts = host.split("::");
	if (doubleColonParts.length > 2) return null;

	const left = parseIPv6Section(doubleColonParts[0]);
	const right = parseIPv6Section(doubleColonParts[1] ?? "");
	if (!left || !right) return null;

	const missing = 8 - left.length - right.length;
	if (doubleColonParts.length === 1 && missing !== 0) return null;
	if (doubleColonParts.length === 2 && missing < 0) return null;

	return [...left, ...Array.from({ length: missing }, () => 0), ...right];
}

function parseIPv6Section(section: string): number[] | null {
	if (!section) return [];

	const parts = section.split(":");
	const values: number[] = [];
	for (const part of parts) {
		if (!part) return null;
		if (part.includes(".")) {
			const ipv4 = parseIPv4(part);
			if (!ipv4) return null;
			values.push((ipv4[0] << 8) | ipv4[1], (ipv4[2] << 8) | ipv4[3]);
			continue;
		}
		if (!/^[\da-f]{1,4}$/i.test(part)) return null;
		values.push(Number.parseInt(part, 16));
	}

	return values;
}

function isPrivateIPv6(parts: number[]): boolean {
	if (parts.length !== 8) return false;

	const [first, second] = parts;
	const isUnspecified = parts.every((part) => part === 0);
	const isLoopback =
		parts.slice(0, 7).every((part) => part === 0) && parts[7] === 1;
	if (isUnspecified || isLoopback) return true;

	if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
	if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
	if ((first & 0xff00) === 0xff00) return true; // ff00::/8 multicast
	if (first === 0x2001 && (second & 0xfe00) === 0)
		return !isGlobalProtocolAssignment(parts); // 2001::/23
	if (first === 0x2001 && second === 0x0db8) return true; // documentation
	if (first === 0x3fff && (second & 0xf000) === 0) return true; // 3fff::/20 documentation
	if (first === 0x0100 && second === 0 && parts[2] === 0 && parts[3] === 0)
		return true; // 100::/64 discard
	if (first === 0x0100 && second === 0 && parts[2] === 0 && parts[3] === 1)
		return true; // 100:0:0:1::/64 dummy prefix
	if (first === 0x0064 && second === 0xff9b && parts[2] === 1) return true; // 64:ff9b:1::/48 local-use translation

	const isIPv4Mapped =
		parts.slice(0, 5).every((part) => part === 0) && parts[5] === 0xffff;
	if (isIPv4Mapped) {
		return isPrivateIPv4(ipv4FromWords(parts[6], parts[7]));
	}

	const isIPv4Compatible = parts.slice(0, 6).every((part) => part === 0);
	if (isIPv4Compatible) return isPrivateIPv4(ipv4FromWords(parts[6], parts[7]));

	const isIPv4Translated =
		parts.slice(0, 4).every((part) => part === 0) &&
		parts[4] === 0xffff &&
		parts[5] === 0;
	if (isIPv4Translated) return isPrivateIPv4(ipv4FromWords(parts[6], parts[7]));

	const isNat64WellKnown =
		first === 0x0064 &&
		second === 0xff9b &&
		parts.slice(2, 6).every((part) => part === 0);
	if (isNat64WellKnown) return isPrivateIPv4(ipv4FromWords(parts[6], parts[7]));

	const is6to4 = first === 0x2002;
	if (is6to4) return isPrivateIPv4(ipv4FromWords(parts[1], parts[2]));

	// IANA currently allocates only 2000::/3 for ordinary global unicast.
	// Special globally reachable translation/mapping forms return above.
	if ((first & 0xe000) !== 0x2000) return true;

	return false;
}

function isGlobalProtocolAssignment(parts: number[]): boolean {
	const [, second, third] = parts;
	if (second === 0x0001) {
		const isSpecialAddress = parts.slice(2, 7).every((part) => part === 0);
		return isSpecialAddress && parts[7] >= 1 && parts[7] <= 3;
	}
	if (second === 0x0003) return true; // 2001:3::/32
	if (second === 0x0004 && third === 0x0112) return true; // 2001:4:112::/48
	if ((second & 0xfff0) === 0x0020) return true; // 2001:20::/28
	if ((second & 0xfff0) === 0x0030) return true; // 2001:30::/28
	return false;
}

function ipv4FromWords(high: number, low: number): number[] {
	return [high >> 8, high & 0xff, low >> 8, low & 0xff];
}
