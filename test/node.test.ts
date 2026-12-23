import http from "node:http";
import net, { type AddressInfo } from "node:net";
import { brotliCompressSync, deflateSync, gzipSync } from "node:zlib";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { LinkpeekError, preview } from "../src/index.js";
import {
	createPinnedFetch,
	checkLinks as nodeCheckLinks,
	checkLinksStream as nodeCheckLinksStream,
	preview as nodePreview,
} from "../src/node.js";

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
			if (req.url === "/deflate") {
				const body = deflateSync(
					Buffer.from(
						"<html><head><title>Deflate Pinned</title></head><body>Hi</body></html>",
					),
				);
				res.writeHead(200, {
					"content-type": "text/html; charset=utf-8",
					"content-encoding": "deflate",
				});
				res.end(body);
				return;
			}
			if (req.url === "/br") {
				const body = brotliCompressSync(
					Buffer.from(
						"<html><head><title>Brotli Pinned</title></head><body>Hi</body></html>",
					),
				);
				res.writeHead(200, {
					"content-type": "text/html; charset=utf-8",
					"content-encoding": "br",
					"set-cookie": ["a=1", "b=2"],
				});
				res.end(body);
				return;
			}
			if (req.url === "/empty-204") {
				res.writeHead(204);
				res.end();
				return;
			}
			if (req.url === "/bad-gzip") {
				res.writeHead(200, {
					"content-type": "text/html; charset=utf-8",
					"content-encoding": "gzip",
				});
				res.end(Buffer.from("not-valid-gzip-bytes"));
				return;
			}
			if (req.url === "/stream-slow") {
				res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
				res.write("<html><head><title>Partial");
				return;
			}
			if (req.url === "/stacked-encoding") {
				const gz = gzipSync(
					Buffer.from(
						"<html><head><title>Stacked OK</title></head><body>Hi</body></html>",
					),
				);
				const stacked = brotliCompressSync(gz);
				res.writeHead(200, {
					"content-type": "text/html; charset=utf-8",
					"content-encoding": "gzip, br",
				});
				res.end(stacked);
				return;
			}
			if (req.url === "/echo-req") {
				res.writeHead(200, {
					"content-type": "text/plain",
					"x-seen-method": req.method ?? "",
					"x-seen-custom": String(req.headers["x-custom-test"] ?? ""),
				});
				res.end(req.method === "HEAD" ? undefined : "ok");
				return;
			}
			if (req.url === "/premature-close") {
				res.writeHead(200, {
					"content-type": "text/html; charset=utf-8",
					"content-length": "5000",
				});
				res.write("<html><head><title>Half");
				setTimeout(() => res.socket?.destroy(), 20);
				return;
			}
			if (req.url === "/large-body") {
				res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
				res.write("<html><head><title>Large Head</title></head><body>");
				res.end("x".repeat(250_000));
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

		// Already-aborted signal rejects before starting a request
		const preAborted = new AbortController();
		preAborted.abort(new Error("already aborted"));
		await expect(
			pinnedFetch(`http://pinned.test:${port}/page`, {
				signal: preAborted.signal,
			}),
		).rejects.toThrow("already aborted");

		// Abort while streaming body
		const streamAbort = new AbortController();
		const res = await pinnedFetch(`http://pinned.test:${port}/stream-slow`, {
			signal: streamAbort.signal,
		});
		const reader = res.body?.getReader();
		expect(reader).toBeDefined();
		const first = await reader?.read();
		expect(first?.done).toBe(false);
		streamAbort.abort(new Error("mid-stream abort"));
		await expect(reader?.read()).rejects.toThrow("mid-stream abort");
	});

	it("decompresses deflate and brotli, handles 204, URL/Request inputs, and bad gzip", async () => {
		const pinnedFetch = createPinnedFetch({
			allowPrivateIPs: true,
			lookup: async () => [{ address: "127.0.0.1", family: 4 }],
		});

		const deflateResult = await preview(`http://pinned.test:${port}/deflate`, {
			allowPrivateIPs: true,
			fetch: pinnedFetch,
		});
		expect(deflateResult.title).toBe("Deflate Pinned");

		const brResult = await preview(`http://pinned.test:${port}/br`, {
			allowPrivateIPs: true,
			fetch: pinnedFetch,
		});
		expect(brResult.title).toBe("Brotli Pinned");

		// Null-body 204 response + URL input
		const res204 = await pinnedFetch(
			new URL(`http://pinned.test:${port}/empty-204`),
		);
		expect(res204.status).toBe(204);
		expect(res204.body).toBeNull();

		// Request input + default DNS lookup on localhost
		const defaultLocalFetch = createPinnedFetch({ allowPrivateIPs: true });
		const reqRes = await defaultLocalFetch(
			new Request(`http://localhost:${port}/page`),
		);
		expect(reqRes.status).toBe(200);
		await reqRes.body?.cancel();

		// Corrupted gzip stream errors cleanly
		await expect(
			preview(`http://pinned.test:${port}/bad-gzip`, {
				allowPrivateIPs: true,
				fetch: pinnedFetch,
			}),
		).rejects.toMatchObject({
			code: "FETCH_FAILED",
		});
	});

	it("exports a DNS-pinned preview() directly from linkpeek/node", async () => {
		// Blocks private IPs by default
		await expect(
			nodePreview(`http://localhost:${port}/page`),
		).rejects.toMatchObject({
			code: "PRIVATE_NETWORK_BLOCKED",
		});

		// Automatically propagates allowPrivateIPs to the pinned fetch
		const result = await nodePreview(`http://localhost:${port}/page`, {
			allowPrivateIPs: true,
		});
		expect(result.statusCode).toBe(200);
		expect(result.title).toBe("Pinned OK");
	});

	it("preserves Request method and headers, decodes stacked encodings, handles premature close and large bodies", async () => {
		const pinnedFetch = createPinnedFetch({
			allowPrivateIPs: true,
			lookup: async () => [{ address: "127.0.0.1", family: 4 }],
		});

		// Request object method & headers preserved when init is omitted
		const req = new Request(`http://pinned.test:${port}/echo-req`, {
			method: "HEAD",
			headers: { "x-custom-test": "hello-req" },
		});
		const headRes = await pinnedFetch(req);
		expect(headRes.headers.get("x-seen-method")).toBe("HEAD");
		expect(headRes.headers.get("x-seen-custom")).toBe("hello-req");
		expect(headRes.body).toBeNull();

		// Stacked content-encoding: gzip, br (decoded in reverse order: br -> gzip)
		const stackedResult = await preview(
			`http://pinned.test:${port}/stacked-encoding`,
			{ allowPrivateIPs: true, fetch: pinnedFetch },
		);
		expect(stackedResult.title).toBe("Stacked OK");

		// Premature TCP socket close rejects cleanly rather than hanging
		await expect(
			preview(`http://pinned.test:${port}/premature-close`, {
				allowPrivateIPs: true,
				fetch: pinnedFetch,
				timeout: 2_000,
			}),
		).rejects.toMatchObject({
			code: "FETCH_FAILED",
		});

		// Large body stops after </head> with pull-based backpressure
		const largeResult = await preview(`http://pinned.test:${port}/large-body`, {
			allowPrivateIPs: true,
			fetch: pinnedFetch,
		});
		expect(largeResult.title).toBe("Large Head");
		expect(largeResult.truncated).toBe(false);
	});

	it("exports DNS-pinned checkLinks() and checkLinksStream() from linkpeek/node", async () => {
		// Blocks private IPs by default through the DNS-pinned preview()
		const blocked = await nodeCheckLinks(`See http://localhost:${port}/page`);
		expect(blocked.links[0].status).toBe("blocked");
		expect(blocked.links[0].errorCode).toBe("PRIVATE_NETWORK_BLOCKED");

		// Works against local server when allowPrivateIPs is explicitly opted in
		const ok = await nodeCheckLinks(`See http://localhost:${port}/page`, {
			allowPrivateIPs: true,
		});
		expect(ok.links[0].status).toBe("reachable");
		expect(ok.links[0].preview?.title).toBe("Pinned OK");

		async function* chunks() {
			yield `Visit http://localhost:${port}/page now.`;
		}
		const handle = nodeCheckLinksStream(chunks(), { allowPrivateIPs: true });
		for await (const _chunk of handle.stream) {
			// consume
		}
		const streamed = await handle.result;
		expect(streamed.links[0].status).toBe("reachable");
		expect(streamed.links[0].preview?.title).toBe("Pinned OK");

		// Respects caller-supplied fetchImpl override on both helpers
		const customFetch = async () =>
			new Response("<head><title>Custom</title></head>", {
				headers: { "content-type": "text/html" },
			});
		const customChecked = await nodeCheckLinks("https://example.com/a", {
			fetchImpl: customFetch,
		});
		expect(customChecked.links[0].preview?.title).toBe("Custom");

		async function* customChunks() {
			yield "https://example.com/b";
		}
		const customHandle = nodeCheckLinksStream(customChunks(), {
			fetchImpl: customFetch,
		});
		for await (const _c of customHandle.stream) {
			// consume
		}
		expect((await customHandle.result).links[0].preview?.title).toBe("Custom");
	});

	it("merges a body sent in 1-byte chunks into few stream chunks", async () => {
		const rawServer = net.createServer((socket) => {
			socket.on("error", () => {});
			socket.once("data", () => {
				socket.end(
					`HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nTransfer-Encoding: chunked\r\n\r\n${"1\r\na\r\n".repeat(100_000)}0\r\n\r\n`,
				);
			});
		});
		await new Promise<void>((resolve) =>
			rawServer.listen(0, "127.0.0.1", resolve),
		);
		const rawPort = (rawServer.address() as AddressInfo).port;
		const pinnedFetch = createPinnedFetch({
			allowPrivateIPs: true,
			lookup: async () => [{ address: "127.0.0.1", family: 4 }],
		});

		try {
			const response = await pinnedFetch(`http://pinned.test:${rawPort}/`);
			const reader = (response.body as ReadableStream<Uint8Array>).getReader();
			let reads = 0;
			let bytes = 0;
			while (true) {
				const { done, value } = await reader.read();
				if (done) break;
				reads++;
				bytes += value.length;
			}
			expect(bytes).toBe(100_000);
			expect(reads).toBeLessThan(100);
		} finally {
			await new Promise<void>((resolve) => rawServer.close(() => resolve()));
		}
	});

	it("does not keep a whole merge buffer alive for each byte a slow server sends", async () => {
		const rawServer = net.createServer((socket) => {
			socket.on("error", () => {});
			// Each write must arrive as its own read
			socket.setNoDelay(true);
			socket.once("data", () => {
				socket.write(
					"HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nTransfer-Encoding: chunked\r\n\r\n",
				);
				let sent = 0;
				const trickle = () => {
					if (sent++ === 500) return void socket.end("0\r\n\r\n");
					socket.write("1\r\na\r\n");
					setTimeout(trickle, 0);
				};
				trickle();
			});
		});
		await new Promise<void>((resolve) =>
			rawServer.listen(0, "127.0.0.1", resolve),
		);
		const rawPort = (rawServer.address() as AddressInfo).port;
		const pinnedFetch = createPinnedFetch({
			allowPrivateIPs: true,
			lookup: async () => [{ address: "127.0.0.1", family: 4 }],
		});

		try {
			const response = await pinnedFetch(`http://pinned.test:${rawPort}/`);
			const reader = (response.body as ReadableStream<Uint8Array>).getReader();
			let bytes = 0;
			let retained = 0;
			while (true) {
				const { done, value } = await reader.read();
				if (done) break;
				bytes += value.length;
				retained += value.buffer.byteLength;
			}
			expect(bytes).toBe(500);
			expect(retained).toBeLessThan(1_000_000);
		} finally {
			await new Promise<void>((resolve) => rawServer.close(() => resolve()));
		}
	});

	it("rejects with FETCH_FAILED on malformed HTTP status lines instead of throwing uncaught", async () => {
		let rawResponse = "";
		const rawServer = net.createServer((socket) => {
			socket.on("error", () => {});
			socket.once("data", () => {
				socket.end(rawResponse);
			});
		});
		await new Promise<void>((resolve) =>
			rawServer.listen(0, "127.0.0.1", resolve),
		);
		const rawPort = (rawServer.address() as AddressInfo).port;
		const pinnedFetch = createPinnedFetch({
			allowPrivateIPs: true,
			lookup: async () => [{ address: "127.0.0.1", family: 4 }],
		});

		try {
			for (const response of [
				"HTTP/1.1 999 X\r\nContent-Length: 0\r\n\r\n",
				"HTTP/1.1 200 a\x01b\r\nContent-Length: 0\r\n\r\n",
				"HTTP/1.1 204 a\x01b\r\n\r\n",
			]) {
				rawResponse = response;
				await expect(
					pinnedFetch(`http://pinned.test:${rawPort}/`),
				).rejects.toMatchObject({
					name: "LinkpeekError",
					code: "FETCH_FAILED",
				});
			}
		} finally {
			await new Promise<void>((resolve) => rawServer.close(() => resolve()));
		}
	});
});

describe("connection reuse (linkpeek/node)", () => {
	const PAGE = "<html><head><title>Reuse</title></head><body>ok</body></html>";
	let server: http.Server;
	let base: string;
	let connections = 0;
	let lookups = 0;
	const sockets = new Set<net.Socket>();

	const reusingFetch = () =>
		createPinnedFetch({
			allowPrivateIPs: true,
			lookup: async () => {
				lookups++;
				return [{ address: "127.0.0.1", family: 4 }];
			},
		});
	const get = (path: string, fetchImpl: typeof fetch) =>
		preview(`${base}${path}`, { allowPrivateIPs: true, fetch: fetchImpl });

	beforeAll(async () => {
		server = http.createServer((req, res) => {
			const url = req.url ?? "";
			if (url.startsWith("/redirect")) {
				const body = url.includes("huge") ? "x".repeat(5_000_000) : "moved";
				res.writeHead(302, { location: "/page" });
				res.end(body);
				return;
			}
			if (url === "/stalled-redirect") {
				res.writeHead(302, { location: "/page" });
				res.write("moved");
				return;
			}
			if (url === "/large") {
				res.writeHead(200, { "content-type": "text/html" });
				res.end(PAGE + "x".repeat(5_000_000));
				return;
			}
			if (url === "/gzip") {
				res.writeHead(200, {
					"content-type": "text/html",
					"content-encoding": "gzip",
				});
				res.end(gzipSync(PAGE + "x".repeat(200_000)));
				return;
			}
			if (url === "/delayed") {
				setTimeout(() => {
					res.writeHead(200, { "content-type": "text/html" });
					res.end(PAGE);
				}, 50);
				return;
			}
			res.writeHead(200, { "content-type": "text/html" });
			res.end(PAGE);
		});
		server.on("connection", (socket) => {
			connections++;
			sockets.add(socket);
			socket.on("close", () => sockets.delete(socket));
		});
		await new Promise<void>((resolve) =>
			server.listen(0, "127.0.0.1", resolve),
		);
		base = `http://reuse.test:${(server.address() as AddressInfo).port}`;
	});

	afterAll(async () => {
		server.closeAllConnections();
		await new Promise<void>((resolve) => server.close(() => resolve()));
	});

	beforeEach(() => {
		connections = 0;
		lookups = 0;
	});

	it("reuses one validated connection for sequential pages on a host", async () => {
		const fetchImpl = reusingFetch();
		for (let i = 0; i < 10; i++)
			expect((await get(`/page?${i}`, fetchImpl)).title).toBe("Reuse");
		expect(connections).toBe(1);
		// Every connection was opened to an address that was checked for it.
		expect(lookups).toBe(1);
	});

	it("follows a same-host redirect on the same connection", async () => {
		const result = await get("/redirect", reusingFetch());
		expect(result.title).toBe("Reuse");
		expect(connections).toBe(1);
	});

	it("drops the connection instead of downloading a huge redirect body", async () => {
		const result = await get("/redirect-huge", reusingFetch());
		expect(result.title).toBe("Reuse");
		expect(connections).toBe(2);
		expect(lookups).toBe(2);
	});

	it("does not wait for a redirect body that never ends", async () => {
		const started = performance.now();
		const result = await get("/stalled-redirect", reusingFetch());
		expect(result.title).toBe("Reuse");
		expect(performance.now() - started).toBeLessThan(400);
	});

	it("drops the connection when it stops reading a large page early", async () => {
		const fetchImpl = reusingFetch();
		expect((await get("/large", fetchImpl)).title).toBe("Reuse");
		expect((await get("/page", fetchImpl)).title).toBe("Reuse");
		expect(connections).toBe(2);
	});

	it("never closes a connection that already serves another request", async () => {
		const fetchImpl = reusingFetch();
		const first = await fetchImpl(`${base}/gzip`);
		// The wire body is complete, so the connection may go to the next request
		// while the first body is still unread. Cancelling must not touch it.
		await new Promise((resolve) => setTimeout(resolve, 30));
		const second = get("/delayed", fetchImpl);
		await new Promise((resolve) => setTimeout(resolve, 10));
		await first.body?.cancel();
		expect((await second).title).toBe("Reuse");
	});

	it("retries once when the server closed the idle connection", async () => {
		let served = 0;
		const raw = net.createServer((socket) => {
			let onThisSocket = 0;
			socket.on("error", () => {});
			socket.on("data", () => {
				// Answers the first request, then hangs up on the second.
				if (++onThisSocket > 1) return socket.destroy();
				served++;
				socket.write(
					`HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: ${PAGE.length}\r\n\r\n${PAGE}`,
				);
			});
		});
		await new Promise<void>((resolve) => raw.listen(0, "127.0.0.1", resolve));
		const url = `http://reuse.test:${(raw.address() as AddressInfo).port}/`;
		const fetchImpl = reusingFetch();
		try {
			const read = async (init?: RequestInit) =>
				(await fetchImpl(url, init)).text();
			expect(await read()).toBe(PAGE);
			expect(await read()).toBe(PAGE);
			expect(served).toBe(2);
			// Not safe to repeat, so the caller sees the error. The retry above
			// used its own connection, so prime the pool again first.
			expect(await read()).toBe(PAGE);
			await expect(read({ method: "POST" })).rejects.toMatchObject({
				code: "ECONNRESET",
			});
		} finally {
			await new Promise<void>((resolve) => raw.close(() => resolve()));
		}
	});

	it("does not retry when a new connection fails", async () => {
		let hits = 0;
		const raw = net.createServer((socket) => {
			hits++;
			socket.on("error", () => {});
			socket.on("data", () => socket.destroy());
		});
		await new Promise<void>((resolve) => raw.listen(0, "127.0.0.1", resolve));
		try {
			await expect(
				reusingFetch()(
					`http://reuse.test:${(raw.address() as AddressInfo).port}/`,
				),
			).rejects.toMatchObject({ code: "ECONNRESET" });
			expect(hits).toBe(1);
		} finally {
			await new Promise<void>((resolve) => raw.close(() => resolve()));
		}
	});

	it("never hands a connection opened with allowPrivateIPs to a public-only fetch", async () => {
		const url = `http://localhost:${(server.address() as AddressInfo).port}/page`;
		const open = createPinnedFetch({ allowPrivateIPs: true });
		await (await open(url)).text();
		// Same default resolver, but this one must resolve and refuse by itself.
		await expect(createPinnedFetch()(url)).rejects.toMatchObject({
			code: "PRIVATE_NETWORK_BLOCKED",
		});
	});

	it("re-checks DNS for every new connection after the pool is empty", async () => {
		let address = "127.0.0.1";
		const seen: string[] = [];
		const fetchImpl = createPinnedFetch({
			allowPrivateIPs: true,
			lookup: async () => {
				seen.push(address);
				return [{ address, family: 4 }];
			},
		});
		await (await fetchImpl(`${base}/page`)).text();
		address = "127.0.0.2";
		await (await fetchImpl(`${base}/page`)).text();
		expect(seen).toEqual(["127.0.0.1"]);
		for (const socket of sockets) socket.destroy();
		await new Promise((resolve) => setTimeout(resolve, 20));
		await fetchImpl(`${base}/page`).catch(() => {});
		expect(seen).toEqual(["127.0.0.1", "127.0.0.2"]);
	});
});
