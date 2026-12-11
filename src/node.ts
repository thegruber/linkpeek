import type { LookupAddress } from "node:dns";
import { lookup as dnsLookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import type { Readable, Transform } from "node:stream";
import zlib from "node:zlib";
import {
	preview as corePreview,
	isPrivateHost,
	LinkpeekError,
	type PreviewOptions,
	type PreviewResult,
	validateUrl,
} from "./index.js";
import {
	type CheckLinksOptions,
	type CheckLinksResult,
	type CheckLinksStreamHandle,
	type CheckLinksStreamOptions,
	checkLinks as coreCheckLinks,
	checkLinksStream as coreCheckLinksStream,
} from "./links.js";

/** A single IP address returned by a DNS lookup. */
export interface PinnedLookupResult {
	/** Resolved IPv4 or IPv6 address. */
	address: string;
	/** IP address family (`4` or `6`). */
	family: 4 | 6;
}

/** Options for `createPinnedFetch()`. */
export interface PinnedFetchOptions {
	/**
	 * Allow connecting to private/internal IP addresses (default: `false`).
	 * Leave `false` for user-supplied URLs.
	 */
	allowPrivateIPs?: boolean;
	/**
	 * Custom DNS resolver (defaults to `node:dns/promises` `lookup(host, { all: true })`).
	 * Useful for deterministic testing or custom DNS servers.
	 */
	lookup?: (hostname: string) => Promise<PinnedLookupResult[]>;
}

const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_CONTENT_ENCODINGS = 3;
// Body chunks that arrive in the same turn of the event loop are merged up to
// this size, so a server sending 1-byte chunks can't cost one stream chunk
// (and one read) per byte.
const MERGE_CHUNK_BYTES = 64 * 1024;

let defaultPublicFetch: typeof globalThis.fetch | null = null;
let defaultPrivateFetch: typeof globalThis.fetch | null = null;

/**
 * Extract link preview metadata from a URL on Node.js with DNS-pinned SSRF
 * protection enabled by default.
 *
 * Drop-in Node.js counterpart to `preview()` from `"linkpeek"`: unless you
 * supply your own `options.fetch`, every hop resolves DNS once, blocks private
 * or internal answers before opening a socket, and connects directly to the
 * validated IP (closing the DNS-rebinding window with no extra dependencies).
 *
 * @example
 * ```ts
 * import { preview } from "linkpeek/node";
 *
 * const card = await preview("https://example.com");
 * ```
 */
export async function preview(
	url: string,
	options: PreviewOptions = {},
): Promise<PreviewResult> {
	if (options.fetch) {
		return await corePreview(url, options);
	}
	let pinnedFetch: typeof globalThis.fetch;
	if (options.allowPrivateIPs) {
		if (!defaultPrivateFetch) {
			defaultPrivateFetch = createPinnedFetch({ allowPrivateIPs: true });
		}
		pinnedFetch = defaultPrivateFetch;
	} else {
		if (!defaultPublicFetch) {
			defaultPublicFetch = createPinnedFetch({ allowPrivateIPs: false });
		}
		pinnedFetch = defaultPublicFetch;
	}
	return await corePreview(url, { ...options, fetch: pinnedFetch });
}

/**
 * Verify links on Node.js with DNS-pinned SSRF protection enabled by default.
 *
 * Drop-in Node.js counterpart to `checkLinks()` from `"linkpeek/links"`:
 * unless you supply your own `options.previewFn` or `options.fetchImpl`, every
 * outbound check uses `preview()` from `"linkpeek/node"`.
 */
export async function checkLinks(
	input: string | readonly string[],
	options: CheckLinksOptions = {},
): Promise<CheckLinksResult> {
	if (options.previewFn || options.fetchImpl) {
		return await coreCheckLinks(input, options);
	}
	return await coreCheckLinks(input, { ...options, previewFn: preview });
}

/**
 * Verify links in a live text stream on Node.js with DNS-pinned SSRF
 * protection enabled by default.
 */
export function checkLinksStream(
	input: AsyncIterable<string> | ReadableStream<string>,
	options: CheckLinksStreamOptions = {},
): CheckLinksStreamHandle {
	if (options.previewFn || options.fetchImpl) {
		return coreCheckLinksStream(input, options);
	}
	return coreCheckLinksStream(input, { ...options, previewFn: preview });
}

/**
 * Create a Node.js `fetch` implementation that pins each connection to its
 * validated DNS answer, closing the DNS-rebinding window between lookup and
 * socket connect.
 *
 * Pass the returned function as `options.fetch` to `preview()`, or import
 * `preview` directly from `"linkpeek/node"` for the default pinned setup. Uses
 * only built-in Node.js modules (`node:http`, `node:https`, `node:dns/promises`,
 * `node:zlib`) with no extra dependencies.
 *
 * @example
 * ```ts
 * import { preview } from "linkpeek";
 * import { createPinnedFetch } from "linkpeek/node";
 *
 * const card = await preview(url, { fetch: createPinnedFetch() });
 * ```
 */
export function createPinnedFetch(
	options: PinnedFetchOptions = {},
): typeof globalThis.fetch {
	const allowPrivateIPs = options.allowPrivateIPs === true;
	const resolve = options.lookup ?? defaultLookup;

	return async function pinnedFetch(
		input: RequestInfo | URL,
		init?: RequestInit,
	): Promise<Response> {
		const isRequest =
			typeof Request !== "undefined" && input instanceof Request;
		const signal = init?.signal ?? (isRequest ? input.signal : undefined);
		if (signal?.aborted) {
			throw signal.reason ?? new DOMException("Aborted", "AbortError");
		}

		const urlString =
			typeof input === "string"
				? input
				: input instanceof URL
					? input.href
					: input.url;

		validateUrl(urlString, allowPrivateIPs);
		const url = new URL(urlString);
		const method = (
			init?.method ?? (isRequest ? input.method : "GET")
		).toUpperCase();
		const headers = normalizeHeaders(
			init?.headers ?? (isRequest ? input.headers : undefined),
		);
		if (!("accept-encoding" in headers)) {
			headers["accept-encoding"] = "gzip, deflate, br";
		}

		const isHttps = url.protocol === "https:";
		const transport = isHttps ? https : http;

		return await new Promise<Response>((resolveResponse, rejectResponse) => {
			let settled = false;
			let req: http.ClientRequest | null = null;

			const cleanupAbort = () => {
				signal?.removeEventListener("abort", onAbort);
			};

			const fail = (error: unknown) => {
				if (settled) return;
				settled = true;
				cleanupAbort();
				req?.destroy();
				rejectResponse(error);
			};

			const onAbort = () => {
				fail(signal?.reason ?? new DOMException("Aborted", "AbortError"));
			};

			if (signal) {
				signal.addEventListener("abort", onAbort, { once: true });
			}

			const customLookup: http.RequestOptions["lookup"] = (
				hostname,
				lookupOpts,
				cb,
			) => {
				resolve(hostname).then(
					(addresses) => {
						if (signal?.aborted) {
							cb(
								asError(
									signal.reason ?? new DOMException("Aborted", "AbortError"),
								),
								"",
								4,
							);
							return;
						}
						if (!Array.isArray(addresses) || addresses.length === 0) {
							cb(
								new LinkpeekError(
									"FETCH_FAILED",
									`Could not resolve ${hostname}`,
								),
								"",
								4,
							);
							return;
						}
						if (
							!allowPrivateIPs &&
							addresses.some((entry) => isPrivateHost(entry.address))
						) {
							cb(
								new LinkpeekError(
									"PRIVATE_NETWORK_BLOCKED",
									"URLs pointing to private/internal networks are not allowed",
								),
								"",
								4,
							);
							return;
						}
						if (typeof lookupOpts === "object" && lookupOpts?.all) {
							const list: LookupAddress[] = addresses.map((a) => ({
								address: a.address,
								family: a.family,
							}));
							(
								cb as (
									err: NodeJS.ErrnoException | null,
									addresses: LookupAddress[],
								) => void
							)(null, list);
							return;
						}
						cb(null, addresses[0].address, addresses[0].family);
					},
					(err) => {
						if (err instanceof LinkpeekError) {
							cb(err as NodeJS.ErrnoException, "", 4);
							return;
						}
						cb(
							new LinkpeekError(
								"FETCH_FAILED",
								`Could not resolve ${hostname}`,
								{ cause: err },
							) as NodeJS.ErrnoException,
							"",
							4,
						);
					},
				);
			};

			req = transport.request(
				url,
				{
					method,
					headers,
					agent: false,
					lookup: customLookup,
				},
				(res) => {
					if (settled) {
						res.destroy();
						return;
					}

					let decoders: Readable[] = [];
					let webBody: ReadableStream<Uint8Array> | null = null;
					try {
						const status = res.statusCode ?? 200;
						const statusText = res.statusMessage ?? "";
						const responseHeaders = toWebHeaders(res.headers);

						let response: Response;
						if (
							NULL_BODY_STATUSES.has(status) ||
							REDIRECT_STATUSES.has(status) ||
							method === "HEAD"
						) {
							response = new Response(null, {
								status,
								statusText,
								headers: responseHeaders,
							});
							res.resume();
							res.destroy();
						} else {
							const decoded = createDecodedStream(res, responseHeaders);
							decoders = decoded.decoders;
							webBody = readableToWebStream(
								decoded.stream,
								decoders,
								res,
								req,
								signal,
							);
							response = new Response(webBody, {
								status,
								statusText,
								headers: responseHeaders,
							});
						}

						defineResponseUrl(response, url.href);
						settled = true;
						cleanupAbort();
						resolveResponse(response);
					} catch (err) {
						webBody?.cancel().catch(() => {});
						for (const decoder of decoders) decoder.destroy();
						res.destroy();
						fail(
							new LinkpeekError(
								"FETCH_FAILED",
								`Invalid HTTP response: ${err instanceof Error ? err.message : String(err)}`,
								{ cause: err },
							),
						);
					}
				},
			);

			req.on("error", (err) => {
				fail(err);
			});

			req.end();
		});
	};
}

async function defaultLookup(hostname: string): Promise<PinnedLookupResult[]> {
	const results = await dnsLookup(hostname, { all: true });
	return results.map((entry) => ({
		address: entry.address,
		family: entry.family === 6 ? 6 : 4,
	}));
}

function normalizeHeaders(
	headersInit: HeadersInit | undefined,
): Record<string, string> {
	const out: Record<string, string> = {};
	if (!headersInit) return out;
	const h = new Headers(headersInit);
	h.forEach((value, key) => {
		out[key.toLowerCase()] = value;
	});
	return out;
}

function toWebHeaders(raw: http.IncomingHttpHeaders): Headers {
	const headers = new Headers();
	for (const [key, value] of Object.entries(raw)) {
		if (value === undefined) continue;
		if (Array.isArray(value)) {
			for (const item of value) headers.append(key, item);
		} else {
			headers.set(key, value);
		}
	}
	return headers;
}

function createDecodedStream(
	res: http.IncomingMessage,
	headers: Headers,
): { stream: Readable; decoders: Readable[] } {
	const raw = headers.get("content-encoding");
	if (!raw) return { stream: res, decoders: [] };

	const encodings = raw
		.toLowerCase()
		.split(",")
		.map((part) => part.trim())
		.filter((part) => part.length > 0 && part !== "identity");

	if (encodings.length === 0 || encodings.length > MAX_CONTENT_ENCODINGS) {
		return { stream: res, decoders: [] };
	}

	// RFC 9110 §8.4: stacked content-encodings are decoded in reverse order.
	const decoders: Transform[] = [];
	let current: Readable = res;
	for (let i = encodings.length - 1; i >= 0; i--) {
		const enc = encodings[i];
		let decoder: Transform | null = null;
		if (enc === "gzip" || enc === "x-gzip") decoder = zlib.createGunzip();
		else if (enc === "deflate") decoder = zlib.createInflate();
		else if (enc === "br") decoder = zlib.createBrotliDecompress();
		else {
			for (const d of decoders) d.destroy();
			return { stream: res, decoders: [] };
		}
		const prev = current;
		const next = decoder;
		prev.on("error", (err) => next.destroy(err));
		prev.pipe(next);
		decoders.push(next);
		current = next;
	}

	headers.delete("content-encoding");
	headers.delete("content-length");
	return { stream: current, decoders };
}

function readableToWebStream(
	stream: Readable,
	decoders: Readable[],
	res: http.IncomingMessage,
	req: http.ClientRequest | null,
	signal: AbortSignal | undefined,
): ReadableStream<Uint8Array> {
	let done = false;

	const teardown = () => {
		if (done) return;
		done = true;
		signal?.removeEventListener("abort", onAbort);
		for (const decoder of decoders) decoder.destroy();
		res.destroy();
		req?.destroy();
	};

	let onAbort = () => {};

	return new ReadableStream<Uint8Array>({
		start(controller) {
			onAbort = () => {
				if (done) return;
				const reason =
					signal?.reason ?? new DOMException("Aborted", "AbortError");
				teardown();
				try {
					controller.error(reason);
				} catch {
					// Controller already closed/errored.
				}
			};

			if (signal?.aborted) {
				onAbort();
				return;
			}
			signal?.addEventListener("abort", onAbort, { once: true });

			const enqueue = (bytes: Uint8Array) => {
				controller.enqueue(bytes);
				if (controller.desiredSize !== null && controller.desiredSize <= 0) {
					stream.pause();
				}
			};

			// Smaller chunks are copied into one buffer at once, so each of them
			// can be collected right away instead of living until the flush.
			const pending = new Uint8Array(MERGE_CHUNK_BYTES);
			let pendingBytes = 0;
			let flushQueued = false;
			// A synchronous flush can leave an earlier setImmediate queued; it then
			// flushes whatever arrived since, a little early, which is harmless.
			const flush = () => {
				flushQueued = false;
				if (done || pendingBytes === 0) return;
				// A copy, so a slow server's few bytes never pin the whole buffer.
				const merged = pending.slice(0, pendingBytes);
				pendingBytes = 0;
				enqueue(merged);
			};

			stream.on("data", (chunk: Buffer | string) => {
				if (done) return;
				const bytes = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
				if (bytes.byteLength >= MERGE_CHUNK_BYTES) {
					flush();
					enqueue(
						new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
					);
					return;
				}
				if (pendingBytes + bytes.byteLength > MERGE_CHUNK_BYTES) flush();
				pending.set(bytes, pendingBytes);
				pendingBytes += bytes.byteLength;
				if (!flushQueued) {
					flushQueued = true;
					setImmediate(flush);
				}
			});

			stream.on("end", () => {
				if (done) return;
				flush();
				done = true;
				signal?.removeEventListener("abort", onAbort);
				controller.close();
			});

			stream.on("error", (err) => {
				if (done) return;
				teardown();
				try {
					controller.error(err);
				} catch {
					// Controller already closed/errored.
				}
			});

			stream.on("close", () => {
				if (done) return;
				teardown();
				try {
					controller.error(new Error("Premature close"));
				} catch {
					// Controller already closed/errored.
				}
			});
		},
		pull() {
			if (!done) stream.resume();
		},
		cancel() {
			teardown();
		},
	});
}

function defineResponseUrl(response: Response, url: string): void {
	try {
		Object.defineProperty(response, "url", {
			value: url,
			configurable: true,
		});
	} catch {
		// Ignore if non-configurable in a future runtime.
	}
}

function asError(value: unknown): NodeJS.ErrnoException {
	return value instanceof Error ? value : new Error(String(value));
}
