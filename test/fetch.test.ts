import { afterEach, describe, expect, it, vi } from "vitest";
import { LinkpeekError } from "../src/errors.js";
import { fetchUrl } from "../src/fetch.js";
import { extractMetaRefreshUrl, parseHTML } from "../src/parse.js";

const encoder = new TextEncoder();

function htmlResponse(chunks: string[], init: ResponseInit = {}): Response {
	const stream = new ReadableStream<Uint8Array>({
		start(controller) {
			for (const chunk of chunks) {
				controller.enqueue(encoder.encode(chunk));
			}
			controller.close();
		},
	});

	return new Response(stream, {
		...init,
		headers: {
			"content-type": "text/html; charset=utf-8",
			...init.headers,
		},
	});
}

function chunkedBytesResponse(
	chunks: Uint8Array[],
	contentType = "text/html",
	onCancel?: () => void | Promise<void>,
): Response {
	const queue = [...chunks];
	const stream = new ReadableStream<Uint8Array>({
		cancel() {
			return onCancel?.();
		},
		pull(controller) {
			const chunk = queue.shift();
			if (chunk) controller.enqueue(chunk);
			else controller.close();
		},
	});

	return new Response(stream, {
		headers: { "content-type": contentType },
	});
}

describe("fetchUrl", () => {
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it("enforces maxBytes exactly when a stream chunk crosses the limit", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => htmlResponse(["abc", "defgh"])),
		);

		const result = await fetchUrl("https://example.com", { maxBytes: 5 });

		expect(result.html).toBe("abcde");
	});

	it.each([0, 30_000])(
		"cancels a stalled body once the byte budget or head is complete (maxBytes=%s)",
		async (maxBytes) => {
			let canceled = false;
			const body = new ReadableStream<Uint8Array>(
				{
					start(controller) {
						if (maxBytes)
							controller.enqueue(
								encoder.encode("<head><title>Ready</title></head>"),
							);
					},
					pull(controller) {
						// A second read must not be needed. Fail deterministically instead of hanging.
						controller.error(
							new Error("Read beyond the completed head or zero budget"),
						);
					},
					cancel() {
						canceled = true;
					},
				},
				{ highWaterMark: 0 },
			);
			const result = await fetchUrl("https://example.com", {
				maxBytes,
				fetch: async () =>
					new Response(body, { headers: { "content-type": "text/html" } }),
			});
			expect(result.html).toBe(
				maxBytes ? "<head><title>Ready</title></head>" : "",
			);
			expect(canceled).toBe(true);
		},
	);

	it("retains a positive response smaller than a sub-kilobyte limit", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => htmlResponse(["small response"])),
		);

		const result = await fetchUrl("https://example.com", { maxBytes: 100 });

		expect(result.html).toBe("small response");
	});

	it("retains exactly maxBytes when the stream lands on the boundary", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => htmlResponse(["abc", "de", "ignored"])),
		);

		const result = await fetchUrl("https://example.com", { maxBytes: 5 });

		expect(result.html).toBe("abcde");
	});

	it("slices an oversized first chunk to maxBytes", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => htmlResponse(["first chunk is oversized"])),
		);

		const result = await fetchUrl("https://example.com", { maxBytes: 5 });

		expect(result.html).toBe("first");
	});

	it("rejects non-finite maxBytes before fetching", async () => {
		const fetchMock = vi.fn(async () => htmlResponse(["abcdef"]));
		vi.stubGlobal("fetch", fetchMock);

		await expect(
			fetchUrl("https://example.com", { maxBytes: Number.NaN }),
		).rejects.toThrow("maxBytes must be a finite number");
		await expect(
			fetchUrl("https://example.com", { maxBytes: Number.POSITIVE_INFINITY }),
		).rejects.toThrow("maxBytes must be a finite number");
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("detects HTML content types case-insensitively", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(
				async () =>
					new Response(encoder.encode("<title>Case</title>"), {
						status: 200,
						headers: { "content-type": "Text/HTML; Charset=UTF-8" },
					}),
			),
		);

		const result = await fetchUrl("https://example.com");

		expect(result.isHtml).toBe(true);
		expect(result.html).toBe("<title>Case</title>");
	});

	it("forwards non-sensitive custom headers", async () => {
		const fetchMock = vi.fn(async () => htmlResponse(["<title>ok</title>"]));
		vi.stubGlobal("fetch", fetchMock);

		await fetchUrl("https://example.com", {
			headers: { "X-Preview-Locale": "en-US" },
		});

		expect(fetchMock).toHaveBeenCalledWith(
			"https://example.com",
			expect.objectContaining({
				headers: expect.objectContaining({ "X-Preview-Locale": "en-US" }),
			}),
		);
	});

	it("rejects credential-bearing custom headers", async () => {
		const fetchMock = vi.fn(async () => htmlResponse(["<title>ok</title>"]));
		vi.stubGlobal("fetch", fetchMock);

		await expect(
			fetchUrl("https://example.com", {
				headers: { Authorization: "Bearer test-value" },
			}),
		).rejects.toThrow("Sensitive request headers are not allowed");
		await expect(
			fetchUrl("https://example.com", {
				headers: { Cookie: "session=test-value" },
			}),
		).rejects.toThrow("Sensitive request headers are not allowed");
		await expect(
			fetchUrl("https://example.com", {
				headers: { "X-Api-Key": "test-value" },
			}),
		).rejects.toThrow("Sensitive request headers are not allowed");
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("follows public redirects manually and reports the final URL", async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(
				new Response(null, {
					status: 302,
					headers: { location: "/next" },
				}),
			)
			.mockResolvedValueOnce(htmlResponse(["<title>Redirected</title>"]));
		vi.stubGlobal("fetch", fetchMock);

		const result = await fetchUrl("https://example.com/start");

		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(fetchMock).toHaveBeenNthCalledWith(
			2,
			"https://example.com/next",
			expect.objectContaining({ redirect: "manual" }),
		);
		expect(result.finalUrl).toBe("https://example.com/next");
		expect(result.statusCode).toBe(200);
	});

	it("cancels redirect response bodies before following", async () => {
		let canceled = false;
		const redirectBody = new ReadableStream<Uint8Array>({
			cancel() {
				canceled = true;
			},
			start(controller) {
				controller.enqueue(encoder.encode("redirect body"));
			},
		});
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(
				new Response(redirectBody, {
					status: 302,
					headers: { location: "/next" },
				}),
			)
			.mockResolvedValueOnce(htmlResponse(["<title>Redirected</title>"]));
		vi.stubGlobal("fetch", fetchMock);

		await fetchUrl("https://example.com/start");

		expect(canceled).toBe(true);
	});

	it("blocks redirects to private network targets", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(
				async () =>
					new Response(null, {
						status: 302,
						headers: { location: "http://127.0.0.1/admin" },
					}),
			),
		);

		await expect(fetchUrl("https://example.com/start")).rejects.toThrow(
			"private/internal",
		);
	});

	it("cancels blocked redirect response bodies before throwing", async () => {
		let canceled = false;
		const redirectBody = new ReadableStream<Uint8Array>({
			cancel() {
				canceled = true;
			},
			start(controller) {
				controller.enqueue(encoder.encode("blocked redirect body"));
			},
		});
		vi.stubGlobal(
			"fetch",
			vi.fn(
				async () =>
					new Response(redirectBody, {
						status: 302,
						headers: { location: "http://127.0.0.1/admin" },
					}),
			),
		);

		await expect(fetchUrl("https://example.com/start")).rejects.toThrow(
			"private/internal",
		);
		expect(canceled).toBe(true);
	});

	it.each([
		["following redirects", {}],
		["with followRedirects: false", { followRedirects: false }],
	])(
		"rejects a browser's opaque redirect %s instead of reading an empty page",
		async (_, options) => {
			// Browsers answer redirect: "manual" with status 0, no Location and no
			// body. Response can't be constructed that way, so patch the getters.
			const opaque = new Response(null);
			Object.defineProperty(opaque, "type", { value: "opaqueredirect" });
			Object.defineProperty(opaque, "status", { value: 0 });
			const fetchMock = vi.fn(async () => opaque);
			vi.stubGlobal("fetch", fetchMock);

			const error = await fetchUrl("https://example.com/start", options).catch(
				(err: unknown) => err,
			);

			expect(error).toBeInstanceOf(LinkpeekError);
			expect(error).toMatchObject({ code: "FETCH_FAILED" });
			expect((error as Error).message).toMatch(/redirect/i);
			expect(fetchMock).toHaveBeenCalledTimes(1);
		},
	);

	it("returns a manual redirect response when followRedirects is false", async () => {
		const fetchMock = vi.fn(
			async () =>
				new Response(null, {
					status: 302,
					headers: { location: "https://example.com/next" },
				}),
		);
		vi.stubGlobal("fetch", fetchMock);

		const result = await fetchUrl("https://example.com/start", {
			followRedirects: false,
		});

		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(result.finalUrl).toBe("https://example.com/start");
		expect(result.statusCode).toBe(302);
	});

	it("throws when the redirect chain exceeds the redirect limit", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(
				async () =>
					new Response(null, {
						status: 302,
						headers: { location: "/again" },
					}),
			),
		);

		await expect(fetchUrl("https://example.com/start")).rejects.toThrow(
			"Too many redirects",
		);
	});

	it("throws a typed TIMEOUT error after the configured timeout", async () => {
		vi.useFakeTimers();
		const fetchMock = vi.fn(
			(_url: string, init?: RequestInit) =>
				new Promise<Response>((_resolve, reject) => {
					init?.signal?.addEventListener(
						"abort",
						() => reject(new DOMException("Aborted", "AbortError")),
						{ once: true },
					);
				}),
		);
		vi.stubGlobal("fetch", fetchMock);

		const result = fetchUrl("https://example.com/start", { timeout: 10 });
		const assertion = expect(result).rejects.toMatchObject({
			name: "LinkpeekError",
			code: "TIMEOUT",
		});
		await vi.advanceTimersByTimeAsync(10);

		await assertion;
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it("keeps the timeout active while waiting for response-body bytes", async () => {
		vi.useFakeTimers();
		const result = fetchUrl("https://example.com", {
			timeout: 10,
			fetch: async (_url, init) =>
				new Response(
					new ReadableStream({
						start(controller) {
							init?.signal?.addEventListener(
								"abort",
								() => controller.error(init.signal?.reason),
								{ once: true },
							);
						},
					}),
					{ headers: { "content-type": "text/html" } },
				),
		});
		const assertion = expect(result).rejects.toMatchObject({
			name: "LinkpeekError",
			code: "TIMEOUT",
		});
		await vi.advanceTimersByTimeAsync(10);
		await assertion;
	});

	it("rethrows a caller abort without wrapping it as a timeout", async () => {
		const fetchMock = vi.fn(
			(_url: string, init?: RequestInit) =>
				new Promise<Response>((_resolve, reject) => {
					init?.signal?.addEventListener(
						"abort",
						() => reject(new DOMException("Aborted", "AbortError")),
						{ once: true },
					);
				}),
		);
		vi.stubGlobal("fetch", fetchMock);

		const controller = new AbortController();
		const result = fetchUrl("https://example.com/start", {
			signal: controller.signal,
		});
		controller.abort();

		await expect(result).rejects.toThrow("Aborted");
		await expect(result).rejects.not.toBeInstanceOf(LinkpeekError);
	});

	it("rethrows a caller abort while awaiting the response body", async () => {
		let enteredPendingRead = () => {};
		const pendingRead = new Promise<void>((resolve) => {
			enteredPendingRead = resolve;
		});
		let pullCount = 0;
		const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
			const body = new ReadableStream<Uint8Array>({
				start(controller) {
					init?.signal?.addEventListener(
						"abort",
						() =>
							controller.error(
								init.signal?.reason ??
									new DOMException("Aborted", "AbortError"),
							),
						{ once: true },
					);
				},
				pull(controller) {
					pullCount++;
					if (pullCount === 1) {
						controller.enqueue(encoder.encode("<html><head><title>Partial"));
						return;
					}
					enteredPendingRead();
					return new Promise<void>(() => {});
				},
			});
			return Promise.resolve(
				new Response(body, {
					headers: { "content-type": "text/html; charset=utf-8" },
				}),
			);
		});
		vi.stubGlobal("fetch", fetchMock);

		const controller = new AbortController();
		const result = fetchUrl("https://example.com/start", {
			signal: controller.signal,
		});
		await pendingRead;
		controller.abort(new DOMException("Caller stopped", "AbortError"));

		await expect(result).rejects.toThrow("Caller stopped");
		await expect(result).rejects.not.toBeInstanceOf(LinkpeekError);
	});

	it("rejects immediately when the caller signal is already aborted", async () => {
		const fetchMock = vi.fn(async () => htmlResponse(["<title>ok</title>"]));
		vi.stubGlobal("fetch", fetchMock);

		const controller = new AbortController();
		controller.abort();

		await expect(
			fetchUrl("https://example.com", { signal: controller.signal }),
		).rejects.toThrow();
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("uses a caller-provided fetch implementation", async () => {
		const globalFetchMock = vi.fn(async () =>
			htmlResponse(["<title>g</title>"]),
		);
		vi.stubGlobal("fetch", globalFetchMock);
		const customFetch = vi.fn(async () =>
			htmlResponse(["<title>Custom</title>"]),
		);

		const result = await fetchUrl("https://example.com", {
			fetch: customFetch as unknown as typeof globalThis.fetch,
		});

		expect(customFetch).toHaveBeenCalledTimes(1);
		expect(globalFetchMock).not.toHaveBeenCalled();
		expect(result.html).toBe("<title>Custom</title>");
	});

	it("respects a custom maxRedirects limit", async () => {
		const fetchMock = vi.fn(
			async () =>
				new Response(null, {
					status: 302,
					headers: { location: "/again" },
				}),
		);
		vi.stubGlobal("fetch", fetchMock);

		await expect(
			fetchUrl("https://example.com/start", { maxRedirects: 2 }),
		).rejects.toThrow("Too many redirects");
		expect(fetchMock).toHaveBeenCalledTimes(3);
	});

	it("cancels the response body before throwing on too many redirects", async () => {
		let cancelCount = 0;
		let bodyCount = 0;
		const fetchMock = vi.fn(async () => {
			bodyCount++;
			const body = new ReadableStream<Uint8Array>({
				cancel() {
					cancelCount++;
				},
				start(controller) {
					controller.enqueue(encoder.encode("redirect body"));
				},
			});
			return new Response(body, {
				status: 302,
				headers: { location: "/again" },
			});
		});
		vi.stubGlobal("fetch", fetchMock);

		await expect(fetchUrl("https://example.com/start")).rejects.toThrow(
			"Too many redirects",
		);
		expect(cancelCount).toBe(bodyCount);
	});

	it("cancels non-HTML response bodies", async () => {
		let canceled = false;
		const body = new ReadableStream<Uint8Array>({
			cancel() {
				canceled = true;
			},
			start(controller) {
				controller.enqueue(encoder.encode('{"a":1}'));
			},
		});
		vi.stubGlobal(
			"fetch",
			vi.fn(
				async () =>
					new Response(body, {
						status: 200,
						headers: { "content-type": "application/json" },
					}),
			),
		);

		const result = await fetchUrl("https://example.com/data.json");

		expect(result.isHtml).toBe(false);
		expect(canceled).toBe(true);
	});

	it("overrides default headers case-insensitively instead of merging", async () => {
		const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
			htmlResponse(["<title>ok</title>"]),
		);
		vi.stubGlobal("fetch", fetchMock);

		await fetchUrl("https://example.com", {
			headers: { "user-agent": "MyBot/1.0" },
		});

		const headers = fetchMock.mock.calls[0]?.[1]?.headers as Record<
			string,
			string
		>;
		const userAgentKeys = Object.keys(headers).filter(
			(key) => key.toLowerCase() === "user-agent",
		);
		expect(userAgentKeys).toHaveLength(1);
		expect(headers[userAgentKeys[0]]).toBe("MyBot/1.0");
	});

	it("drops custom headers on cross-origin redirects but keeps defaults", async () => {
		const fetchMock = vi
			.fn<(url: string, init?: RequestInit) => Promise<Response>>()
			.mockResolvedValueOnce(
				new Response(null, {
					status: 302,
					headers: { location: "https://other.example.org/page" },
				}),
			)
			.mockResolvedValueOnce(htmlResponse(["<title>Other</title>"]));
		vi.stubGlobal("fetch", fetchMock);

		await fetchUrl("https://example.com/start", {
			headers: { "X-Preview-Locale": "en-US" },
		});

		const firstHeaders = fetchMock.mock.calls[0]?.[1]?.headers as Record<
			string,
			string
		>;
		const secondHeaders = fetchMock.mock.calls[1]?.[1]?.headers as Record<
			string,
			string
		>;
		expect(firstHeaders["X-Preview-Locale"]).toBe("en-US");
		expect(secondHeaders["X-Preview-Locale"]).toBeUndefined();
		expect(secondHeaders["User-Agent"]).toBeTruthy();
	});

	it("keeps custom headers on same-origin redirects", async () => {
		const fetchMock = vi
			.fn<(url: string, init?: RequestInit) => Promise<Response>>()
			.mockResolvedValueOnce(
				new Response(null, {
					status: 302,
					headers: { location: "/next" },
				}),
			)
			.mockResolvedValueOnce(htmlResponse(["<title>Next</title>"]));
		vi.stubGlobal("fetch", fetchMock);

		await fetchUrl("https://example.com/start", {
			headers: { "X-Preview-Locale": "en-US" },
		});

		const secondHeaders = fetchMock.mock.calls[1]?.[1]?.headers as Record<
			string,
			string
		>;
		expect(secondHeaders["X-Preview-Locale"]).toBe("en-US");
	});
});

describe("charset detection", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	function bytesResponse(bytes: Uint8Array, contentType: string): Response {
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(bytes);
				controller.close();
			},
		});
		return new Response(stream, {
			headers: { "content-type": contentType },
		});
	}

	function concatBytes(...parts: Uint8Array[]): Uint8Array {
		const total = parts.reduce((sum, part) => sum + part.length, 0);
		const combined = new Uint8Array(total);
		let offset = 0;
		for (const part of parts) {
			combined.set(part, offset);
			offset += part.length;
		}
		return combined;
	}

	// "Привет" in windows-1251
	const cyrillicCp1251 = new Uint8Array([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]);

	it("reads charset from a meta tag when the header has none", async () => {
		const bytes = concatBytes(
			encoder.encode('<html><head><meta charset="windows-1251"><title>'),
			cyrillicCp1251,
			encoder.encode("</title></head></html>"),
		);
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => bytesResponse(bytes, "text/html")),
		);

		const result = await fetchUrl("https://example.com");

		expect(result.html).toContain("Привет");
	});

	it("reads charset from http-equiv content-type meta tags", async () => {
		const bytes = concatBytes(
			encoder.encode(
				'<html><head><meta http-equiv="Content-Type" content="text/html; charset=windows-1251"><title>',
			),
			cyrillicCp1251,
			encoder.encode("</title></head></html>"),
		);
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => bytesResponse(bytes, "text/html")),
		);

		const result = await fetchUrl("https://example.com");

		expect(result.html).toContain("Привет");
	});

	it("prefers the Content-Type header charset over meta tags", async () => {
		const bytes = concatBytes(
			encoder.encode('<html><head><meta charset="utf-8"><title>'),
			cyrillicCp1251,
			encoder.encode("</title></head></html>"),
		);
		vi.stubGlobal(
			"fetch",
			vi.fn(async () =>
				bytesResponse(bytes, "text/html; charset=windows-1251"),
			),
		);

		const result = await fetchUrl("https://example.com");

		expect(result.html).toContain("Привет");
	});

	it("lets a split BOM override a conflicting HTTP charset", async () => {
		const bytes = Buffer.concat([
			Buffer.from([0xff, 0xfe]),
			Buffer.from("<head><title>Café</title></head>", "utf16le"),
		]);
		const result = await fetchUrl("https://example.com", {
			fetch: async () =>
				chunkedBytesResponse(
					[bytes.subarray(0, 1), bytes.subarray(1, 3), bytes.subarray(3)],
					"text/html; charset=windows-1251",
				),
		});
		expect(result.html).toBe("<head><title>Café</title></head>");
	});

	it.each([
		'<!-- <meta charset="windows-1251"> -->',
		`<script>const text = '<meta charset="windows-1251">';</script>`,
		'<template><meta charset="windows-1251"></template>',
		'<meta content="charset=windows-1251">',
	])("ignores inert or invalid charset declarations: %s", async (prefix) => {
		const page = `<head>${prefix}<meta charset="utf-8"><title>Café</title></head>`;
		const result = await fetchUrl("https://example.com", {
			fetch: async () => chunkedBytesResponse([encoder.encode(page)]),
		});
		expect(result.html).toBe(page);
	});

	it.each([
		[
			"a meta tag",
			'<meta http-equiv="Content-Type" content="text/html; charset=Shift_JIS">',
			"text/html",
		],
		["the Content-Type header", "", "text/html; charset=Shift_JIS"],
	])(
		"decodes Shift_JIS declared in %s with multi-byte characters split across chunks",
		async (_, meta, contentType) => {
			// "阿部寛のホームページ" in Shift_JIS; trail bytes such as 0x7a ("z") and
			// 0x5b ("[") fall in the ASCII range, so byte-wise decoding garbles it.
			const title = new Uint8Array([
				0x88, 0xa2, 0x95, 0x94, 0x8a, 0xb0, 0x82, 0xcc, 0x83, 0x7a, 0x81, 0x5b,
				0x83, 0x80, 0x83, 0x79, 0x81, 0x5b, 0x83, 0x57,
			]);
			const bytes = concatBytes(
				encoder.encode(`<html><head>${meta}<title>`),
				title,
				encoder.encode("</title></head></html>"),
			);
			const chunks = Array.from(bytes, (byte) => new Uint8Array([byte]));

			const result = await fetchUrl("https://example.com", {
				fetch: async () => chunkedBytesResponse(chunks, contentType),
			});

			expect(result.html).toContain("<title>阿部寛のホームページ</title>");
		},
	);

	it("detects UTF-16LE from a byte order mark", async () => {
		const utf16 = Buffer.from("<html><head><title>Hi</title>", "utf16le");
		const bytes = concatBytes(
			new Uint8Array([0xff, 0xfe]),
			new Uint8Array(utf16),
		);
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => bytesResponse(bytes, "text/html")),
		);

		const result = await fetchUrl("https://example.com");

		expect(result.html).toContain("<title>Hi</title>");
	});
});

describe("early head cancellation", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("preserves a headerless legacy charset after the 1024-byte prescan", async () => {
		const asciiPrefix = encoder.encode(
			`<html><head><meta charset="windows-1251"><style>${"x".repeat(1_100)}</style><title>`,
		);
		const cyrillic = new Uint8Array([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]);
		const suffix = encoder.encode(
			`</title></head><body>${"unused".repeat(4_000)}</body></html>`,
		);
		const bytes = new Uint8Array(
			asciiPrefix.length + cyrillic.length + suffix.length,
		);
		bytes.set(asciiPrefix);
		bytes.set(cyrillic, asciiPrefix.length);
		bytes.set(suffix, asciiPrefix.length + cyrillic.length);
		const chunks = Array.from(
			{ length: Math.ceil(bytes.length / 127) },
			(_, index) => bytes.slice(index * 127, (index + 1) * 127),
		);
		let canceled = false;
		vi.stubGlobal(
			"fetch",
			vi.fn(async () =>
				chunkedBytesResponse(chunks, "text/html", () => {
					canceled = true;
				}),
			),
		);

		const result = await fetchUrl("https://example.com");

		expect(result.html).toContain("<title>Привет</title>");
		expect(canceled).toBe(true);
		expect(result.html.length).toBeLessThan(2_000);
	});

	it("handles a UTF-16 BOM and odd stream chunk boundaries", async () => {
		const page = `<html><head><style>${"x".repeat(600)}</style><title>Žluťoučký</title></head><body>${"unused".repeat(2_000)}</body></html>`;
		const encoded = Buffer.from(page, "utf16le");
		const bytes = new Uint8Array(encoded.length + 2);
		bytes.set([0xff, 0xfe]);
		bytes.set(encoded, 2);
		const chunks = Array.from(
			{ length: Math.ceil(bytes.length / 3) },
			(_, index) => bytes.slice(index * 3, (index + 1) * 3),
		);
		let canceled = false;
		vi.stubGlobal(
			"fetch",
			vi.fn(async () =>
				chunkedBytesResponse(chunks, "text/html", () => {
					canceled = true;
				}),
			),
		);

		const result = await fetchUrl("https://example.com");

		expect(result.html).toContain("<title>Žluťoučký</title>");
		expect(canceled).toBe(true);
		expect(result.html).not.toContain("unusedunused");
	});

	it("detects a UTF-16BE BOM before early cancellation", async () => {
		const page = `<html><head><style>${"x".repeat(600)}</style><title>BE title</title></head><body>${"unused".repeat(2_000)}</body></html>`;
		const littleEndian = Buffer.from(page, "utf16le");
		const bytes = new Uint8Array(littleEndian.length + 2);
		bytes.set([0xfe, 0xff]);
		for (let index = 0; index < littleEndian.length; index += 2) {
			bytes[index + 2] = littleEndian[index + 1];
			bytes[index + 3] = littleEndian[index];
		}
		const chunks = Array.from(
			{ length: Math.ceil(bytes.length / 5) },
			(_, index) => bytes.slice(index * 5, (index + 1) * 5),
		);
		let canceled = false;
		vi.stubGlobal(
			"fetch",
			vi.fn(async () =>
				chunkedBytesResponse(chunks, "text/html", () => {
					canceled = true;
				}),
			),
		);

		const result = await fetchUrl("https://example.com");

		expect(result.html).toContain("<title>BE title</title>");
		expect(canceled).toBe(true);
		expect(result.html).not.toContain("unusedunused");
	});

	it("preserves UTF-8 characters split across chunks", async () => {
		const euro = encoder.encode("€");
		let canceled = false;
		const chunks = [
			encoder.encode("<html><head><title>Price "),
			euro.slice(0, 1),
			euro.slice(1),
			encoder.encode("10</title></head>"),
			encoder.encode(`<body>${"unused".repeat(1_000)}</body>`),
		];
		vi.stubGlobal(
			"fetch",
			vi.fn(async () =>
				chunkedBytesResponse(chunks, "text/html; charset=utf-8", () => {
					canceled = true;
				}),
			),
		);

		const result = await fetchUrl("https://example.com");

		expect(result.html).toContain("<title>Price €10</title>");
		expect(canceled).toBe(true);
		expect(result.html).not.toContain("unused");
	});

	it("ignores a literal closing-head string in script and detects a split tag", async () => {
		let canceled = false;
		const chunks = [
			encoder.encode('<html><head><script>const marker = "</head>";</script>'),
			encoder.encode("<title>Still in head</title></he"),
			encoder.encode("ad>"),
			encoder.encode(`<body>${"unused".repeat(1_000)}</body>`),
		];
		vi.stubGlobal(
			"fetch",
			vi.fn(async () =>
				chunkedBytesResponse(chunks, "text/html; charset=utf-8", () => {
					canceled = true;
				}),
			),
		);

		const result = await fetchUrl("https://example.com");

		expect(result.html).toContain("<title>Still in head</title>");
		expect(canceled).toBe(true);
		expect(result.html).not.toContain("unused");
	});

	it("stops on an implicit body and tolerates a rejected cancel", async () => {
		const chunks = [
			encoder.encode("<html><head><title>Implicit</title>"),
			encoder.encode("<main>Body starts"),
			encoder.encode(`${"unused".repeat(1_000)}</main>`),
		];
		vi.stubGlobal(
			"fetch",
			vi.fn(async () =>
				chunkedBytesResponse(chunks, "text/html; charset=utf-8", async () => {
					throw new Error("transport already closed");
				}),
			),
		);

		const result = await fetchUrl("https://example.com");

		expect(result.html).toContain("<title>Implicit</title>");
		expect(result.html).toContain("<main>Body starts");
		expect(result.html).not.toContain("unused");
	});

	it("returns an unterminated head at EOF", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () =>
				chunkedBytesResponse(
					[encoder.encode("<html><head><title>EOF title</title>")],
					"text/html; charset=utf-8",
				),
			),
		);

		const result = await fetchUrl("https://example.com");

		expect(result.html).toBe("<html><head><title>EOF title</title>");
	});
});

describe("fetch hardening", () => {
	function withUrl(response: Response, url: string): Response {
		Object.defineProperty(response, "url", { value: url });
		return response;
	}

	it("validates response.url from a custom fetch that followed redirects itself", async () => {
		const customFetch = vi.fn(async () =>
			withUrl(
				htmlResponse(["<title>Internal</title>"]),
				"http://169.254.169.254/latest/meta-data/",
			),
		);
		await expect(
			fetchUrl("https://example.com/start", { fetch: customFetch }),
		).rejects.toMatchObject({ code: "PRIVATE_NETWORK_BLOCKED" });
	});

	it("keeps a public response.url reported by a custom fetch", async () => {
		const customFetch = vi.fn(async () =>
			withUrl(
				htmlResponse(["<title>Moved</title>"]),
				"https://www.example.com/moved",
			),
		);
		const result = await fetchUrl("https://example.com/start", {
			fetch: customFetch,
		});
		expect(result.finalUrl).toBe("https://www.example.com/moved");
	});

	it("checks a normalised response.url once, not as a second target", async () => {
		const customFetch = vi.fn(async () =>
			withUrl(htmlResponse(["<title>Home</title>"]), "https://example.com/"),
		);
		const resolveHost = vi.fn(async () => ["93.184.215.14"]);
		await fetchUrl("https://Example.com#top", {
			fetch: customFetch,
			resolveHost,
		});
		expect(resolveHost).toHaveBeenCalledTimes(1);
	});

	it("resolves a relative response.url against the request", async () => {
		const customFetch = vi.fn(async () =>
			withUrl(htmlResponse(["<title>Moved</title>"]), "/moved"),
		);
		const result = await fetchUrl("https://example.com/start", {
			fetch: customFetch,
		});
		expect(result.finalUrl).toBe("https://example.com/moved");
	});

	it("falls through an unknown Content-Type charset label to the meta prescan", async () => {
		// "Привет" in windows-1251
		const cyrillic = new Uint8Array([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]);
		const head = encoder.encode(
			'<html><head><meta charset="windows-1251"><title>',
		);
		const tail = encoder.encode("</title></head></html>");
		const bytes = new Uint8Array(head.length + cyrillic.length + tail.length);
		bytes.set(head);
		bytes.set(cyrillic, head.length);
		bytes.set(tail, head.length + cyrillic.length);
		const result = await fetchUrl("https://example.com", {
			fetch: async () =>
				chunkedBytesResponse([bytes], "text/html; charset=bogus"),
		});
		expect(result.html).toContain("<title>Привет</title>");
	});

	it("sniffs HTML when the Content-Type header is missing", async () => {
		const result = await fetchUrl("https://example.com", {
			fetch: async () => {
				const response = new Response(
					"  <!DOCTYPE html><html><head><title>No type</title></head></html>",
				);
				response.headers.delete("content-type");
				return response;
			},
		});
		expect(result.isHtml).toBe(true);
		expect(result.html).toContain("<title>No type</title>");
	});

	it("does not treat a missing Content-Type binary body as HTML", async () => {
		const result = await fetchUrl("https://example.com/file", {
			fetch: async () => {
				const response = new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
				response.headers.delete("content-type");
				return response;
			},
		});
		expect(result.isHtml).toBe(false);
		expect(result.html).toBe("");
	});

	it("wraps network failures in a FETCH_FAILED LinkpeekError with the cause", async () => {
		const cause = new TypeError("fetch failed");
		try {
			await fetchUrl("https://example.com", {
				fetch: async () => {
					throw cause;
				},
			});
			expect.unreachable();
		} catch (err) {
			expect(err).toBeInstanceOf(LinkpeekError);
			expect((err as LinkpeekError).code).toBe("FETCH_FAILED");
			expect((err as LinkpeekError).cause).toBe(cause);
		}
	});

	it("still rethrows a caller abort as-is", async () => {
		const controller = new AbortController();
		const reason = new Error("caller stop");
		await expect(
			fetchUrl("https://example.com", {
				signal: controller.signal,
				fetch: async (_url, init) => {
					controller.abort(reason);
					throw init?.signal?.reason;
				},
			}),
		).rejects.toBe(reason);
	});

	it("does not report truncated when the body is exactly maxBytes long", async () => {
		const page = "<html><head><title>x</title></head><body>done</body></html>";
		const result = await fetchUrl("https://example.com", {
			fetch: async () => htmlResponse([page]),
			includeBodyContent: true,
			maxBytes: encoder.encode(page).length,
		});
		expect(result.truncated).toBe(false);
	});

	it("keeps the bytes it has when a body stalls right at maxBytes", async () => {
		const page = `<html><head><title>kept</title><style>${"a{}".repeat(50)}`;
		let canceled = false;
		const result = await fetchUrl("https://example.com", {
			fetch: async (_input, init) =>
				new Response(
					new ReadableStream<Uint8Array>({
						start(controller) {
							// Exactly maxBytes, then the server stops sending. Like
							// platform fetch, the body errors when the request aborts.
							controller.enqueue(encoder.encode(page));
							init?.signal?.addEventListener("abort", () =>
								controller.error(init.signal?.reason),
							);
						},
						cancel() {
							canceled = true;
						},
					}),
					{ headers: { "content-type": "text/html" } },
				),
			maxBytes: encoder.encode(page).length,
			timeout: 1_000,
		});
		expect(result.html).toBe(page);
		expect(result.truncated).toBe(true);
		expect(canceled).toBe(true);
	});

	it("waits for a UTF-8 BOM split across chunks before sniffing", async () => {
		const result = await fetchUrl("https://example.com", {
			fetch: async () => {
				const body = new ReadableStream<Uint8Array>({
					start(controller) {
						controller.enqueue(new Uint8Array([0xef]));
						controller.enqueue(
							new Uint8Array([
								0xbb,
								0xbf,
								...encoder.encode("<!doctype html><title>BOM</title>"),
							]),
						);
						controller.close();
					},
				});
				return new Response(body);
			},
		});
		expect(result.isHtml).toBe(true);
		expect(result.html).toContain("<title>BOM</title>");
	});

	it("sniffs only a bounded prefix when a body without Content-Type arrives in 1-byte chunks", async () => {
		let sent = 0;
		const result = await fetchUrl("https://example.com", {
			fetch: async () =>
				new Response(
					new ReadableStream<Uint8Array>({
						pull(controller) {
							if (sent++ < 100_000) controller.enqueue(new Uint8Array([0x20]));
							else controller.close();
						},
					}),
				),
			maxBytes: 200_000,
		});
		expect(result.isHtml).toBe(false);
		expect(sent).toBeLessThan(2_000);
	});

	it("reports truncated when maxBytes ends before </head>", async () => {
		const page = `<html><head><style>${"a{}".repeat(20_000)}</style><meta property="og:title" content="late"></head><body></body></html>`;
		const cut = await fetchUrl("https://example.com", {
			fetch: async () => htmlResponse([page]),
			maxBytes: 30_000,
		});
		expect(cut.truncated).toBe(true);
		const whole = await fetchUrl("https://example.com", {
			fetch: async () => htmlResponse(["<head><title>x</title></head><body>"]),
		});
		expect(whole.truncated).toBe(false);
	});
});

describe("titles far down the head", () => {
	const TAGS =
		'<title>Late</title><meta property="og:image" content="/late.jpg">';
	/** A page of `before` bytes of inline script, then `rest`, in 16 kB chunks. */
	function latePage(before: number, rest: string) {
		const start = "<html><head><script>";
		const end = "</script>";
		const page = `${start}${"x".repeat(before - start.length - end.length)}${end}${rest}`;
		const bytes = encoder.encode(page);
		const state = { sent: 0, canceled: false };
		const fetch = async () =>
			new Response(
				new ReadableStream<Uint8Array>(
					{
						pull(controller) {
							if (state.sent >= bytes.length) return controller.close();
							const chunk = bytes.slice(state.sent, state.sent + 16_384);
							state.sent += chunk.length;
							controller.enqueue(chunk);
						},
						cancel() {
							state.canceled = true;
						},
					},
					{ highWaterMark: 0 },
				),
				{ headers: { "content-type": "text/html" } },
			);
		return { fetch, state };
	}

	it("reads past 30 kB by default until the head with the title ends", async () => {
		const { fetch, state } = latePage(
			830_000,
			`${TAGS}</head><body>${"b".repeat(500_000)}`,
		);
		const result = await fetchUrl("https://example.com", { fetch });
		expect(result.html).toContain(TAGS);
		expect(result.truncated).toBe(false);
		expect(state.canceled).toBe(true);
		expect(state.sent).toBeLessThan(870_000);
	});

	it("reads on when the title comes just before the limit", async () => {
		const { fetch } = latePage(29_970, `${TAGS}</head><body>`);
		const result = await fetchUrl("https://example.com", { fetch });
		expect(result.html).toContain(TAGS);
		expect(result.truncated).toBe(false);
	});

	it("stops soon after a late title when the head goes on", async () => {
		const { fetch, state } = latePage(
			200_000,
			`${TAGS}<style>${"s".repeat(2_000_000)}</style></head>`,
		);
		const result = await fetchUrl("https://example.com", { fetch });
		expect(result.html).toContain(TAGS);
		expect(result.truncated).toBe(true);
		expect(state.sent).toBeLessThan(250_000);
	});

	it("gives up after 1 MB without a title", async () => {
		const { fetch } = latePage(1_500_000, `${TAGS}</head>`);
		const result = await fetchUrl("https://example.com", { fetch });
		expect(result.html).toHaveLength(1_000_000);
		expect(result.truncated).toBe(true);
	});

	it("still stops at 30 kB when the title came early", async () => {
		const page = `<head><title>Early</title><style>${"s".repeat(100_000)}</style></head>`;
		const result = await fetchUrl("https://example.com", {
			fetch: async () => htmlResponse([page]),
		});
		expect(result.html).toHaveLength(30_000);
		expect(result.truncated).toBe(true);
	});

	it("does not report a cut when the body is exactly 30 kB long", async () => {
		const start = "<head><title>Early</title><style>";
		const result = await fetchUrl("https://example.com", {
			fetch: async () =>
				htmlResponse([start + "s".repeat(30_000 - start.length)]),
		});
		expect(result.html).toHaveLength(30_000);
		expect(result.truncated).toBe(false);
	});

	it("keeps an explicit maxBytes as a hard limit", async () => {
		const { fetch } = latePage(60_000, `${TAGS}</head>`);
		const result = await fetchUrl("https://example.com", {
			fetch,
			maxBytes: 30_000,
		});
		expect(result.html).toHaveLength(30_000);
		expect(result.truncated).toBe(true);
	});

	it.each(["<svg>", "<svg><g>", "<head>", "<template>"])(
		"stops at a head of endlessly nested %s",
		async (tag) => {
			const page = `<head>${tag.repeat(1_000_000 / tag.length)}`;
			const start = performance.now();
			const result = await fetchUrl("https://example.com", {
				fetch: async () => htmlResponse(page.match(/.{1,16384}/g) ?? []),
			});
			parseHTML(result.html, "https://example.com");
			extractMetaRefreshUrl(result.html, "https://example.com");
			expect(result.html.length).toBeLessThan(60_000);
			expect(performance.now() - start).toBeLessThan(1000);
		},
	);

	function stallingPage(init?: RequestInit) {
		return new Response(
			new ReadableStream<Uint8Array>({
				start(controller) {
					controller.enqueue(
						encoder.encode(`<head><script>${"x".repeat(40_000)}`),
					);
					init?.signal?.addEventListener("abort", () =>
						controller.error(init.signal?.reason),
					);
				},
			}),
			{ headers: { "content-type": "text/html" } },
		);
	}

	it("returns what it has when the body stalls past 30 kB", async () => {
		const result = await fetchUrl("https://example.com", {
			fetch: async (_url, init) => stallingPage(init),
			timeout: 100,
		});
		expect(result.html.length).toBeGreaterThanOrEqual(30_000);
		expect(result.truncated).toBe(true);
	});

	it("still rejects when the caller aborts past 30 kB", async () => {
		const controller = new AbortController();
		const reason = new Error("caller stop");
		setTimeout(() => controller.abort(reason), 50);
		await expect(
			fetchUrl("https://example.com", {
				fetch: async (_url, init) => stallingPage(init),
				signal: controller.signal,
			}),
		).rejects.toBe(reason);
	});
});

describe("resolveHost hook", () => {
	it("blocks a public hostname that resolves to a private address", async () => {
		const fetchMock = vi.fn(async () => htmlResponse(["<title>x</title>"]));
		await expect(
			fetchUrl("https://rebind.example/", {
				fetch: fetchMock,
				resolveHost: async () => ["93.184.215.14", "10.0.0.5"],
			}),
		).rejects.toMatchObject({ code: "PRIVATE_NETWORK_BLOCKED" });
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("checks every redirect hop", async () => {
		const resolveHost = vi.fn(async (host: string) =>
			host === "internal.example" ? ["127.0.0.1"] : ["93.184.215.14"],
		);
		const fetchMock = vi.fn(
			async () =>
				new Response(null, {
					status: 302,
					headers: { location: "https://internal.example/" },
				}),
		);
		await expect(
			fetchUrl("https://example.com/", { fetch: fetchMock, resolveHost }),
		).rejects.toMatchObject({ code: "PRIVATE_NETWORK_BLOCKED" });
		expect(resolveHost.mock.calls.map(([host]) => host)).toEqual([
			"example.com",
			"internal.example",
		]);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it("skips IP-literal hosts and allows public answers", async () => {
		const resolveHost = vi.fn(async () => ["2606:4700::1111"]);
		const result = await fetchUrl("https://example.com/", {
			fetch: async () => htmlResponse(["<title>ok</title>"]),
			resolveHost,
		});
		expect(result.html).toContain("ok");
		await fetchUrl("https://93.184.215.14/", {
			fetch: async () => htmlResponse(["<title>ok</title>"]),
			resolveHost,
		});
		expect(resolveHost).toHaveBeenCalledTimes(1);
	});

	it("wraps resolver failures in FETCH_FAILED", async () => {
		await expect(
			fetchUrl("https://nx.example/", {
				fetch: async () => htmlResponse(["<title>x</title>"]),
				resolveHost: async () => {
					throw new Error("ENOTFOUND");
				},
			}),
		).rejects.toMatchObject({ code: "FETCH_FAILED" });
	});
});
