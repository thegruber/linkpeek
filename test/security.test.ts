import { describe, expect, it } from "vitest";
import { LinkpeekError } from "../src/errors.js";
import { isPrivateHost, validateUrl } from "../src/fetch.js";
import * as linkpeek from "../src/index.js";

describe("validateUrl", () => {
	it("allows http URLs", () => {
		expect(() => validateUrl("http://example.com")).not.toThrow();
	});

	it("allows https URLs", () => {
		expect(() => validateUrl("https://example.com")).not.toThrow();
	});

	it("rejects ftp URLs", () => {
		expect(() => validateUrl("ftp://example.com")).toThrow(
			"Only http and https URLs are supported",
		);
	});

	it("rejects file URLs", () => {
		expect(() => validateUrl("file:///etc/passwd")).toThrow(
			"Only http and https URLs are supported",
		);
	});

	it("rejects javascript URLs", () => {
		expect(() => validateUrl("javascript:alert(1)")).toThrow(
			"Only http and https URLs are supported",
		);
	});

	it("rejects invalid URLs", () => {
		expect(() => validateUrl("not a url")).toThrow("Invalid URL");
	});

	it("rejects empty string", () => {
		expect(() => validateUrl("")).toThrow("Invalid URL");
	});

	it("rejects URLs with embedded credentials", () => {
		expect(() => validateUrl("https://user@example.com/private")).toThrow(
			"embedded credentials",
		);
		expect(() =>
			validateUrl("https://user:password@example.com/private"),
		).toThrow("embedded credentials");
	});

	it("blocks localhost", () => {
		expect(() => validateUrl("http://localhost/admin")).toThrow("private");
	});

	it("blocks 127.0.0.1", () => {
		expect(() => validateUrl("http://127.0.0.1")).toThrow("private");
	});

	it("blocks 10.x.x.x", () => {
		expect(() => validateUrl("http://10.0.0.1")).toThrow("private");
	});

	it("blocks 172.16-31.x.x", () => {
		expect(() => validateUrl("http://172.16.0.1")).toThrow("private");
		expect(() => validateUrl("http://172.31.255.255")).toThrow("private");
	});

	it("allows 172.15.x.x and 172.32.x.x", () => {
		expect(() => validateUrl("http://172.15.0.1")).not.toThrow();
		expect(() => validateUrl("http://172.32.0.1")).not.toThrow();
	});

	it("blocks 192.168.x.x", () => {
		expect(() => validateUrl("http://192.168.1.1")).toThrow("private");
	});

	it("blocks 169.254.x.x (link-local / cloud metadata)", () => {
		expect(() =>
			validateUrl("http://169.254.169.254/latest/meta-data/"),
		).toThrow("private");
	});

	it("blocks .local domains", () => {
		expect(() => validateUrl("http://myhost.local")).toThrow("private");
	});

	it("blocks .localhost domains", () => {
		expect(() => validateUrl("http://app.localhost:3000")).toThrow("private");
	});

	it("blocks IPv6 loopback", () => {
		expect(() => validateUrl("http://[::1]")).toThrow("private");
	});

	it("blocks IPv6 unique local (fc/fd)", () => {
		expect(() => validateUrl("http://[fd00::1]")).toThrow("private");
	});

	it("blocks IPv6 link-local (fe80)", () => {
		expect(() => validateUrl("http://[fe80::1]")).toThrow("private");
	});

	it("blocks IPv4-mapped IPv6 loopback", () => {
		expect(() => validateUrl("http://[::ffff:127.0.0.1]")).toThrow("private");
	});

	it("blocks IPv4-mapped IPv6 private networks", () => {
		expect(() => validateUrl("http://[::ffff:10.0.0.1]")).toThrow("private");
	});

	it("blocks IPv6 translation prefixes embedding private IPv4 addresses", () => {
		expect(() => validateUrl("http://[64:ff9b::a9fe:a9fe]")).toThrow("private");
		expect(() => validateUrl("http://[2002:a9fe:a9fe::1]")).toThrow("private");
	});

	it("blocks IPv4-translated IPv6 literals embedding private IPv4 addresses", () => {
		expect(() => validateUrl("http://[::ffff:0:10.0.0.1]")).toThrow("private");
		expect(() => validateUrl("http://[::ffff:0:127.0.0.1]")).toThrow("private");
		expect(() => validateUrl("http://[::ffff:0:169.254.169.254]")).toThrow(
			"private",
		);
	});

	it("blocks multicast and reserved IPv4 ranges", () => {
		expect(() => validateUrl("http://224.0.0.1")).toThrow("private");
		expect(() => validateUrl("http://240.0.0.1")).toThrow("private");
		expect(() => validateUrl("http://255.255.255.255")).toThrow("private");
	});

	it("blocks carrier-grade NAT and benchmarking ranges", () => {
		expect(() => validateUrl("http://100.64.0.1")).toThrow("private");
		expect(() => validateUrl("http://198.18.0.1")).toThrow("private");
	});

	it("blocks current IANA non-global and reserved address ranges", () => {
		const blockedUrls = [
			"http://192.0.0.1",
			"http://192.0.0.8",
			"http://192.0.0.170",
			"http://192.88.99.1",
			"http://[100:0:0:1::1]",
			"http://[2001:2::1]",
			"http://[2001:5::1]",
			"http://[2001:1::4]",
			"http://[2001:10::1]",
			"http://[3fff::1]",
			"http://[5f00::1]",
			"http://[4000::1]",
		];

		for (const url of blockedUrls) {
			expect(() => validateUrl(url), url).toThrow("private");
		}
	});

	it("allows public IPs when allowPrivateIPs is false", () => {
		expect(() => validateUrl("http://8.8.8.8")).not.toThrow();
		expect(() => validateUrl("http://93.184.216.34")).not.toThrow();
	});

	it("allows globally reachable IANA protocol-assignment addresses", () => {
		expect(() => validateUrl("http://192.0.0.9")).not.toThrow();
		expect(() => validateUrl("http://192.0.0.10")).not.toThrow();
		expect(() => validateUrl("http://[2001:1::1]")).not.toThrow();
		expect(() => validateUrl("http://[2001:1::2]")).not.toThrow();
		expect(() => validateUrl("http://[2001:1::3]")).not.toThrow();
		expect(() => validateUrl("http://[2001:3::1]")).not.toThrow();
		expect(() => validateUrl("http://[2001:4:112::1]")).not.toThrow();
		expect(() => validateUrl("http://[2001:20::1]")).not.toThrow();
		expect(() => validateUrl("http://[2001:30::1]")).not.toThrow();
	});

	it("allows private IPs when allowPrivateIPs is true", () => {
		expect(() => validateUrl("http://localhost", true)).not.toThrow();
		expect(() => validateUrl("http://127.0.0.1", true)).not.toThrow();
		expect(() => validateUrl("http://10.0.0.1", true)).not.toThrow();
		expect(() => validateUrl("http://192.168.1.1", true)).not.toThrow();
		expect(() => validateUrl("http://169.254.169.254", true)).not.toThrow();
	});

	it("blocks non-dotted-decimal IPv4 encodings normalized by the URL parser", () => {
		// WHATWG URL canonicalizes these host forms to dotted-quad IPv4 before
		// validation runs — pin that assumption so a runtime regression is caught.
		expect(() => validateUrl("http://2130706433/")).toThrow("private");
		expect(() => validateUrl("http://0x7f.0.0.1/")).toThrow("private");
		expect(() => validateUrl("http://017700000001/")).toThrow("private");
		expect(() => validateUrl("http://127.1/")).toThrow("private");
		expect(() => validateUrl("http://0xA9.0xFE.0xA9.0xFE/")).toThrow("private");
	});

	it("blocks hosts with trailing dots", () => {
		expect(() => validateUrl("http://localhost./")).toThrow("private");
	});

	it("throws typed LinkpeekError codes", () => {
		try {
			validateUrl("http://127.0.0.1");
			expect.unreachable();
		} catch (err) {
			expect(err).toBeInstanceOf(LinkpeekError);
			expect(err).toBeInstanceOf(Error);
			expect((err as LinkpeekError).code).toBe("PRIVATE_NETWORK_BLOCKED");
		}

		try {
			validateUrl("ftp://example.com");
			expect.unreachable();
		} catch (err) {
			expect((err as LinkpeekError).code).toBe("UNSUPPORTED_PROTOCOL");
		}

		try {
			validateUrl("not a url");
			expect.unreachable();
		} catch (err) {
			expect((err as LinkpeekError).code).toBe("INVALID_URL");
		}
	});
});

describe("public exports", () => {
	it("exposes validation helpers and the error class", () => {
		expect(linkpeek.validateUrl).toBe(validateUrl);
		expect(linkpeek.isPrivateHost).toBe(isPrivateHost);
		expect(linkpeek.LinkpeekError).toBe(LinkpeekError);
	});
});

describe("isPrivateHost", () => {
	it("detects 0.x.x.x as private", () => {
		expect(isPrivateHost("0.0.0.0")).toBe(true);
	});

	it("returns false for public hostnames", () => {
		expect(isPrivateHost("example.com")).toBe(false);
		expect(isPrivateHost("google.com")).toBe(false);
		expect(isPrivateHost("2001:4860:4860::8888")).toBe(false);
	});
});

describe("isPrivateHost normalization", () => {
	it.each([
		"2130706433",
		"0x7f000001",
		"127.1",
		"0177.0.0.1",
		"0x7f.1",
		"017700000001",
		"0xa9.254.169.254",
		"[::ffff:7f00:1]",
		"[::1]",
		"::1",
	])("blocks the non-canonical loopback/private form %s", (host) => {
		expect(isPrivateHost(host)).toBe(true);
	});

	it.each([
		"metadata.google.internal",
		"service.internal",
		"router.home.arpa",
		"localhost.",
		"LOCALHOST..",
		"app.localhost.",
		"printer.local.",
		"box.localdomain",
		"metadata",
		"intranet",
	])("blocks the internal name %s", (host) => {
		expect(isPrivateHost(host)).toBe(true);
	});

	it.each([
		"example.com",
		"example.com.",
		"8.8.8.8",
		"134744072",
		"internal.example.com",
	])("allows the public host %s", (host) => {
		expect(isPrivateHost(host)).toBe(false);
	});

	it("blocks internal names in validateUrl", () => {
		expect(() =>
			validateUrl("http://metadata.google.internal/computeMetadata/v1/"),
		).toThrow("private");
		expect(() => validateUrl("http://metadata/")).toThrow("private");
	});

	it("strips trailing dots in linear time without ReDoS on interior dot runs", () => {
		expect(isPrivateHost("localhost...")).toBe(true);
		expect(isPrivateHost("...")).toBe(true);

		const dotted = `a${".".repeat(100_000)}b.com`;
		const start = performance.now();
		expect(() => validateUrl(`http://${dotted}/`)).not.toThrow();
		expect(isPrivateHost(dotted)).toBe(false);
		expect(performance.now() - start).toBeLessThan(500);
	});
});
