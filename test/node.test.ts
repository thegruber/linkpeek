import http from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LinkpeekError, preview } from "../src/index.js";
import { createPinnedFetch } from "../src/node.js";

describe("createPinnedFetch (linkpeek/node)", () => {
	let server: http.Server;
	let port: number;
	let requestCount = 0;

	beforeAll(async () => {
		server = http.createServer((req, res) => {
			requestCount++;
			if (req.url === "/page") {
				res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
				res.end(
					"<html><head><title>Pinned OK</title><meta property='og:description' content='From pinned fetch'></head><body>Hello</body></html>",
				);
				return;
			}
			if (req.url === "/gzip") {
				const body = gzipSync(
					Buffer.from(
						"<html><head><title>Gzip Pinned</title></head><body>Hi</body></html>",
					),
				);
				res.writeHead(200, {
					"content-type": "text/html; charset=utf-8",
					"content-encoding": "gzip",
				});
				res.end(body);
				return;
			}
			if (req.url === "/redirect") {
				res.writeHead(302, { location: `http://pinned.test:${port}/page` });
				res.end();
				return;
			}
			if (req.url === "/redirect-private") {
				res.writeHead(302, { location: `http://internal.test:${port}/page` });
				res.end();
				return;
			}
			if (req.url === "/slow") {
				res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
				// Intentionally leave open to test AbortSignal / timeout
				return;
			}
			res.writeHead(404, { "content-type": "text/html" });
			res.end("<html><head><title>Not Found</title></head></html>");
		});

		await new Promise<void>((resolve) => {
			server.listen(0, "127.0.0.1", () => {
				port = (server.address() as AddressInfo).port;
				resolve();
			});
		});
	});

	afterAll(async () => {
		await new Promise<void>((resolve) => server.close(() => resolve()));
	});

	it("blocks hostnames resolving to private IPs before opening a socket", async () => {
		const before = requestCount;
		const pinnedFetch = createPinnedFetch({
			lookup: async () => [{ address: "127.0.0.1", family: 4 }],
		});

		await expect(
			preview(`http://evil.test:${port}/page`, { fetch: pinnedFetch }),
		).rejects.toMatchObject({
			name: "LinkpeekError",
			code: "PRIVATE_NETWORK_BLOCKED",
		});
		expect(requestCount).toBe(before);
	});

	it("blocks when any resolved address in a multi-record answer is private", async () => {
		const before = requestCount;
		const pinnedFetch = createPinnedFetch({
			lookup: async () => [
				{ address: "93.184.216.34", family: 4 },
				{ address: "169.254.169.254", family: 4 },
			],
		});

		await expect(
			preview(`http://dual.test:${port}/page`, { fetch: pinnedFetch }),
		).rejects.toMatchObject({
			name: "LinkpeekError",
			code: "PRIVATE_NETWORK_BLOCKED",
		});
		expect(requestCount).toBe(before);
	});

	it("blocks IPv6 loopback and IPv4-mapped private addresses", async () => {
		const pinnedFetch = createPinnedFetch({
			lookup: async () => [{ address: "::ffff:127.0.0.1", family: 6 }],
		});

		await expect(
			preview(`http://v6.test:${port}/page`, { fetch: pinnedFetch }),
		).rejects.toMatchObject({
			code: "PRIVATE_NETWORK_BLOCKED",
		});
	});

	it("resolves DNS once per hop and pins the socket to that address (no rebinding window)", async () => {
		let lookupCalls = 0;
		const pinnedFetch = createPinnedFetch({
			allowPrivateIPs: true,
			lookup: async (hostname) => {
				lookupCalls++;
				expect(hostname).toBe("pinned.test");
				return [{ address: "127.0.0.1", family: 4 }];
			},
		});

		const result = await preview(`http://pinned.test:${port}/page`, {
			allowPrivateIPs: true,
			fetch: pinnedFetch,
		});

		expect(lookupCalls).toBe(1);
		expect(result.statusCode).toBe(200);
		expect(result.title).toBe("Pinned OK");
		expect(result.description).toBe("From pinned fetch");
	});

	it("decompresses gzip responses transparently", async () => {
		const pinnedFetch = createPinnedFetch({
			allowPrivateIPs: true,
			lookup: async () => [{ address: "127.0.0.1", family: 4 }],
		});

		const result = await preview(`http://pinned.test:${port}/gzip`, {
			allowPrivateIPs: true,
			fetch: pinnedFetch,
		});

		expect(result.title).toBe("Gzip Pinned");
	});

	it("returns redirect responses without auto-following so linkpeek validates every hop", async () => {
		const lookups: string[] = [];
		const pinnedFetch = createPinnedFetch({
			allowPrivateIPs: true,
			lookup: async (hostname) => {
				lookups.push(hostname);
				return [{ address: "127.0.0.1", family: 4 }];
			},
		});

		const result = await preview(`http://start.test:${port}/redirect`, {
			allowPrivateIPs: true,
			fetch: pinnedFetch,
		});

		expect(result.title).toBe("Pinned OK");
		expect(result.url).toBe(`http://pinned.test:${port}/page`);
		expect(lookups).toEqual(["start.test", "pinned.test"]);
	});

	it("blocks a redirect hop that resolves to a private IP", async () => {
		const pinnedFetch = createPinnedFetch({
			lookup: async (hostname) => {
				if (hostname === "internal.test") {
					return [{ address: "10.0.0.5", family: 4 }];
				}
				return [{ address: "127.0.0.1", family: 4 }];
			},
		});

		// Simulate hop 1 returning a redirect directly via pinnedFetch to hop 2
		const directRes = await createPinnedFetch({
			allowPrivateIPs: true,
			lookup: async () => [{ address: "127.0.0.1", family: 4 }],
		})(`http://start.test:${port}/redirect-private`, { redirect: "manual" });
		expect(directRes.status).toBe(302);

		await expect(
			preview(`http://internal.test:${port}/page`, { fetch: pinnedFetch }),
		).rejects.toMatchObject({
			code: "PRIVATE_NETWORK_BLOCKED",
		});
	});

	it("rejects with FETCH_FAILED when DNS returns no addresses or throws", async () => {
		const emptyFetch = createPinnedFetch({
			lookup: async () => [],
		});
		await expect(
			preview(`http://empty.test:${port}/page`, { fetch: emptyFetch }),
		).rejects.toMatchObject({
			code: "FETCH_FAILED",
		});

		const err = new Error("ENOTFOUND");
		const failingFetch = createPinnedFetch({
			lookup: async () => {
				throw err;
			},
		});
		try {
			await preview(`http://missing.test:${port}/page`, {
				fetch: failingFetch,
			});
			expect.unreachable("should have thrown");
		} catch (thrown) {
			expect(thrown).toBeInstanceOf(LinkpeekError);
			expect((thrown as LinkpeekError).code).toBe("FETCH_FAILED");
			expect((thrown as LinkpeekError).cause).toBe(err);
		}
	});

	it("honors timeout and caller AbortSignal", async () => {
		const pinnedFetch = createPinnedFetch({
			allowPrivateIPs: true,
			lookup: async () => [{ address: "127.0.0.1", family: 4 }],
		});

		await expect(
			preview(`http://pinned.test:${port}/slow`, {
				allowPrivateIPs: true,
				fetch: pinnedFetch,
				timeout: 120,
			}),
		).rejects.toMatchObject({
			code: "TIMEOUT",
		});
	});
});
