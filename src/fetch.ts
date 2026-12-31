import { Parser } from "htmlparser2";
import { LinkpeekError } from "./errors.js";
import { createHeadBoundaryDetector } from "./parse.js";
import { resolveHttpUrl } from "./resolve.js";
import type { PreviewOptions } from "./types.js";
import { isIpLiteral, isPrivateHost, validateUrl } from "./validate.js";

export { isPrivateHost, validateUrl } from "./validate.js";

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const DEFAULT_MAX_REDIRECTS = 10;
const SENSITIVE_REQUEST_HEADERS = new Set([
	"authorization",
	"proxy-authorization",
	"cookie",
	"set-cookie",
	"api-key",
	"apikey",
	"x-api-key",
	"x-api-token",
	"x-auth-token",
	"x-access-token",
	"access-token",
	"x-amz-security-token",
	"x-goog-api-key",
	"x-csrf-token",
	"x-xsrf-token",
]);

const DEFAULT_TIMEOUT = 8000;
const MAX_TIMEOUT = 2_147_483_647;
const DEFAULT_MAX_BYTES = 30_000;
// Where the default limit moves while the head has no title yet. YouTube sends
// browsers about 830 kB of scripts before it.
const LATE_TITLE_MAX_BYTES = 1_000_000;
const DEFAULT_USER_AGENT = "Twitterbot/1.0";

export interface FetchResult {
	html: string;
	finalUrl: string;
	contentType: string;
	isHtml: boolean;
	statusCode: number;
	/** Discovered Markdown alternate URL from the HTTP `Link` header, if any. */
	markdownHeaderUrl: string | null;
	/** A bot check answered instead of the site. */
	challenged: boolean;
	/** maxBytes stopped reading before the head (or, with body content, the document) ended. */
	truncated: boolean;
}

/**
 * Per-call state shared by every request one `preview()` makes: one deadline,
 * one abort signal and one redirect budget, so a meta refresh cannot restart
 * the timeout or the redirect count.
 */
export interface FetchContext {
	readonly signal: AbortSignal;
	readonly timeout: number;
	readonly maxRedirects: number;
	readonly startUrl: string;
	readonly startOrigin: string;
	redirects: number;
	timedOut: boolean;
	dispose(): void;
}

/**
 * Validate options and start the call deadline. Callers must `dispose()` the
 * context. Throws the caller's abort reason when the signal is already aborted.
 */
export function createFetchContext(
	url: string,
	options: PreviewOptions = {},
): FetchContext {
	validateUrl(url, options.allowPrivateIPs);
	const timeout = normalizeTimeout(options.timeout ?? DEFAULT_TIMEOUT);
	const maxRedirects = normalizeMaxRedirects(
		options.maxRedirects ?? DEFAULT_MAX_REDIRECTS,
	);
	const external = options.signal;
	if (external?.aborted) {
		throw (
			external.reason ??
			new DOMException("This operation was aborted", "AbortError")
		);
	}

	const controller = new AbortController();
	const onExternalAbort = () => controller.abort(external?.reason);
	external?.addEventListener("abort", onExternalAbort, { once: true });
	const context: FetchContext = {
		signal: controller.signal,
		timeout,
		maxRedirects,
		startUrl: url,
		startOrigin: new URL(url).origin,
		redirects: 0,
		timedOut: false,
		dispose() {
			clearTimeout(timer);
			external?.removeEventListener("abort", onExternalAbort);
		},
	};
	const timer = setTimeout(() => {
		context.timedOut = true;
		controller.abort();
	}, timeout);
	return context;
}

/**
 * Fetch a URL with a streaming body, stopping after the head when possible and
 * always enforcing maxBytes on retained decoded response-body bytes.
 * Returns the HTML string and metadata about the response.
 */
/** response.url resolved against the request, without its fragment. */
function reportedUrl(value: string, base: string): string | undefined {
	if (!value) return undefined;
	try {
		return withoutHash(new URL(value, base).href);
	} catch {
		return undefined;
	}
}

function withoutHash(value: string): string {
	const url = new URL(value);
	url.hash = "";
	return url.href;
}

export async function fetchUrl(
	url: string,
	options: PreviewOptions = {},
	sharedContext?: FetchContext,
): Promise<FetchResult> {
	const context = sharedContext ?? createFetchContext(url, options);
	try {
		// createFetchContext already validated the starting URL.
		if (url !== context.startUrl) validateUrl(url, options.allowPrivateIPs);
		const maxBytes = normalizeMaxBytes(options.maxBytes ?? DEFAULT_MAX_BYTES);
		// A maxBytes the caller set is a promise, so only the default can grow.
		const lateTitleMaxBytes =
			options.maxBytes === undefined ? LATE_TITLE_MAX_BYTES : maxBytes;
		const userAgent = options.userAgent ?? DEFAULT_USER_AGENT;
		const fetchImpl = options.fetch ?? fetch;
		const headers = buildRequestHeaders(userAgent, options.headers);
		// Custom headers stay on the starting origin; cross-origin redirects get
		// defaults only so per-site headers cannot leak to arbitrary hosts.
		const crossOriginHeaders = options.headers
			? buildRequestHeaders(userAgent, undefined)
			: headers;

		// Only await when a resolver is set: an extra tick before fetch() would
		// let a caller abort land before the request starts.
		const checksDns = !!options.resolveHost && !options.allowPrivateIPs;
		let currentUrl = url;
		while (true) {
			if (checksDns)
				await checkResolvedHost(currentUrl, options, context.signal);
			const sameOrigin = new URL(currentUrl).origin === context.startOrigin;
			const response = await fetchImpl(currentUrl, {
				headers: sameOrigin ? headers : crossOriginHeaders,
				redirect: "manual",
				signal: context.signal,
			});

			// Browsers answer redirect: "manual" with an opaque response: status
			// 0, no Location, no body. Reading it would report an empty page.
			if (response.type === "opaqueredirect") {
				response.body?.cancel().catch(() => {});
				throw new LinkpeekError(
					"FETCH_FAILED",
					"Redirect target is hidden by this runtime's fetch (browsers do this for manual redirects)",
				);
			}

			if (
				options.followRedirects !== false &&
				REDIRECT_STATUSES.has(response.status)
			) {
				const location = response.headers.get("location");
				if (location) {
					await response.body?.cancel().catch(() => {});
					if (context.redirects >= context.maxRedirects)
						throw new LinkpeekError("TOO_MANY_REDIRECTS", "Too many redirects");
					let nextUrl: string;
					try {
						nextUrl = new URL(location, currentUrl).href;
					} catch {
						throw new LinkpeekError("INVALID_URL", "Invalid URL");
					}
					validateUrl(nextUrl, options.allowPrivateIPs);
					currentUrl = nextUrl;
					context.redirects++;
					continue;
				}
			}

			// A custom fetch that ignored redirect: "manual" reports where it
			// ended up; that target never passed through the checks above.
			// Compared without the fragment and after URL normalisation, so a
			// fetch that merely reports "https://Example.com" as
			// "https://example.com/" is not checked a second time.
			const reported = reportedUrl(response.url, currentUrl);
			if (reported && reported !== withoutHash(currentUrl)) {
				try {
					validateUrl(reported, options.allowPrivateIPs);
					if (checksDns)
						await checkResolvedHost(reported, options, context.signal);
				} catch (error) {
					response.body?.cancel().catch(() => {});
					throw error;
				}
				currentUrl = reported;
			}

			return await readFetchResponse(
				response,
				currentUrl,
				maxBytes,
				lateTitleMaxBytes,
				options.includeBodyContent !== true,
				options.signal,
			);
		}
	} catch (err) {
		if (err instanceof LinkpeekError) throw err;
		if (context.timedOut)
			throw new LinkpeekError(
				"TIMEOUT",
				`Request timed out after ${context.timeout}ms`,
				{ cause: err },
			);
		if (options.signal?.aborted) throw err;
		throw new LinkpeekError(
			"FETCH_FAILED",
			`Request failed: ${err instanceof Error ? err.message : String(err)}`,
			{ cause: err },
		);
	} finally {
		if (!sharedContext) context.dispose();
	}
}

/**
 * Opt-in DNS check: resolve the hop's hostname with the caller's resolver and
 * refuse private answers. Platform fetch still performs its own lookup, so this
 * narrows DNS rebinding to the gap between the two lookups.
 */
async function checkResolvedHost(
	url: string,
	options: PreviewOptions,
	signal: AbortSignal,
): Promise<void> {
	if (!options.resolveHost) return;
	const { hostname } = new URL(url);
	if (isIpLiteral(hostname)) return;
	let addresses: string[];
	try {
		addresses = await abortable(options.resolveHost(hostname), signal);
	} catch (error) {
		if (signal.aborted) throw error;
		throw new LinkpeekError("FETCH_FAILED", `Could not resolve ${hostname}`, {
			cause: error,
		});
	}
	if (!Array.isArray(addresses) || addresses.length === 0)
		throw new LinkpeekError("FETCH_FAILED", `Could not resolve ${hostname}`);
	if (addresses.some((address) => isPrivateHost(address)))
		throw new LinkpeekError(
			"PRIVATE_NETWORK_BLOCKED",
			"URLs pointing to private/internal networks are not allowed",
		);
}

function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
	if (signal.aborted) return Promise.reject(signal.reason);
	return new Promise((resolve, reject) => {
		const onAbort = () => reject(signal.reason);
		signal.addEventListener("abort", onAbort, { once: true });
		promise.then(resolve, reject).finally(() => {
			signal.removeEventListener("abort", onAbort);
		});
	});
}

function normalizeMaxBytes(maxBytes: number): number {
	if (!Number.isFinite(maxBytes)) {
		throw new LinkpeekError(
			"INVALID_OPTIONS",
			"maxBytes must be a finite number",
		);
	}
	return Math.max(0, Math.floor(maxBytes));
}

function normalizeTimeout(timeout: number): number {
	if (!Number.isFinite(timeout) || timeout < 0 || timeout > MAX_TIMEOUT) {
		throw new LinkpeekError(
			"INVALID_OPTIONS",
			`timeout must be between 0 and ${MAX_TIMEOUT} milliseconds`,
		);
	}
	return timeout;
}

function normalizeMaxRedirects(maxRedirects: number): number {
	if (!Number.isSafeInteger(maxRedirects) || maxRedirects < 0) {
		throw new LinkpeekError(
			"INVALID_OPTIONS",
			"maxRedirects must be a non-negative integer",
		);
	}
	return maxRedirects;
}

function buildRequestHeaders(
	userAgent: string,
	headers: Record<string, string> | undefined,
): Record<string, string> {
	const requestHeaders: Record<string, string> = {
		"User-Agent": userAgent,
		Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
		"Accept-Language": "en-US,en;q=0.5",
	};

	for (const [name, value] of Object.entries(headers ?? {})) {
		const headerName = name.trim();
		if (isSensitiveRequestHeader(headerName)) {
			throw new LinkpeekError(
				"SENSITIVE_HEADER",
				"Sensitive request headers are not allowed",
			);
		}
		// Replace defaults case-insensitively so e.g. "user-agent" overrides
		// "User-Agent" instead of fetch merging both into one header.
		const normalized = headerName.toLowerCase();
		for (const existing of Object.keys(requestHeaders)) {
			if (existing.toLowerCase() === normalized)
				delete requestHeaders[existing];
		}
		requestHeaders[headerName] = value;
	}

	return requestHeaders;
}

function isSensitiveRequestHeader(name: string): boolean {
	const normalized = name.toLowerCase();
	return (
		SENSITIVE_REQUEST_HEADERS.has(normalized) ||
		normalized.endsWith("-authorization")
	);
}

/**
 * How long to wait for the end of a body that reached maxBytes exactly. An
 * end that has already arrived can still take a few event-loop turns to come
 * through, e.g. from Node's zlib threadpool for a compressed body.
 */
const END_GRACE_MS = 20;

/**
 * Whether the stream ends right here, without waiting on the network: anything
 * still pending after END_GRACE_MS counts as more data.
 */
async function endedAlready(
	reader: ReadableStreamDefaultReader<Uint8Array>,
): Promise<boolean> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			reader.read().then(
				(next) => next.done,
				() => false,
			),
			new Promise<boolean>((resolve) => {
				timer = setTimeout(resolve, END_GRACE_MS, false);
			}),
		]);
	} finally {
		clearTimeout(timer);
	}
}

async function readFetchResponse(
	response: Response,
	finalUrl: string,
	maxBytes: number,
	lateTitleMaxBytes: number,
	stopAfterHead: boolean,
	signal: AbortSignal | undefined,
): Promise<FetchResult> {
	const statusCode = response.status;
	const contentType = response.headers.get("content-type") || "";
	const challenged = isBotChallenge(response.headers);
	const markdownHeaderUrl = extractMarkdownLinkHeader(
		response.headers.get("link"),
		finalUrl,
	);
	const normalizedContentType = contentType.toLowerCase();
	// No Content-Type: sniff the first bytes like a browser would.
	let sniffing = normalizedContentType.trim() === "";
	let isHtml =
		normalizedContentType.includes("text/html") ||
		normalizedContentType.includes("xhtml");

	if ((!isHtml && !sniffing) || !response.body || maxBytes === 0) {
		// Drain unused bodies so the connection is released immediately.
		response.body?.cancel().catch(() => {});
		return {
			html: "",
			finalUrl,
			contentType,
			isHtml,
			statusCode,
			markdownHeaderUrl,
			challenged,
			truncated: false,
		};
	}

	// Unknown labels (charset=bogus) fall through to the document prescan.
	const headerCharset = supportedEncoding(extractHeaderCharset(contentType));

	// Stream body with byte limit
	const reader = response.body.getReader();
	const chunks: Uint8Array[] = [];
	let totalBytes = 0;
	let hitLimit = false;
	let limit = maxBytes;
	let rest: Uint8Array | null = null;
	const headDetector = stopAfterHead ? createHeadBoundaryDetector() : null;
	let headDecoder: TextDecoder | null = null;
	while (true) {
		let value: Uint8Array | null = rest;
		rest = null;
		if (!value) {
			try {
				const next = await reader.read();
				if (next.done) break;
				value = next.value;
			} catch (error) {
				// Reading on for a late title must not cost the result that the
				// first maxBytes already gave.
				if (limit === maxBytes || signal?.aborted) throw error;
				hitLimit = true;
				break;
			}
		}
		const remaining = limit - totalBytes;
		const cut = value.length > remaining;
		const chunk = cut ? value.slice(0, remaining) : value;
		chunks.push(chunk);
		totalBytes += chunk.length;

		if (sniffing) {
			// Like browsers, decide from the first SNIFF_BYTES only. Re-reading a
			// longer prefix on every chunk would cost quadratic time.
			const verdict = sniffHtml(
				combineChunks(chunks, totalBytes).subarray(0, SNIFF_BYTES),
				totalBytes >= SNIFF_BYTES,
			);
			if (verdict === false) break;
			if (verdict === true) {
				sniffing = false;
				isHtml = true;
			}
		}

		if (headDetector && !sniffing) {
			if (headDecoder) {
				headDetector.write(headDecoder.decode(chunk, { stream: true }));
			} else if (totalBytes >= 3 || totalBytes >= maxBytes) {
				// Wait only for a possible split BOM. ASCII-compatible encodings
				// share the head markup; final text decoding uses the full prescan.
				const buffered = combineChunks(chunks, totalBytes);
				headDecoder = createTextDecoder(detectCharset(headerCharset, buffered));
				headDetector.write(headDecoder.decode(buffered, { stream: true }));
			}
			if (headDetector.headClosed) break;
			if (limit > maxBytes) {
				if (!headDetector.expectsTitleTags) {
					hitLimit = true;
					break;
				}
			} else if (
				totalBytes >= maxBytes &&
				lateTitleMaxBytes > maxBytes &&
				headDetector.expectsTitleTags
			) {
				limit = lateTitleMaxBytes;
				if (cut) rest = value.subarray(remaining);
				continue;
			}
		}
		if (totalBytes >= limit) {
			// A body that ends exactly at the limit was not cut: look once, but
			// only at what has already arrived. Waiting for the network here
			// would let a server that stalls at the limit time out the request.
			hitLimit = cut || !(await endedAlready(reader));
			break;
		}
	}
	reader.cancel().catch(() => {});

	const combined = combineChunks(chunks, totalBytes);
	if (sniffing && sniffHtml(combined.subarray(0, SNIFF_BYTES), true))
		isHtml = true;
	if (headDetector && !headDecoder && isHtml) {
		headDecoder = createTextDecoder(detectCharset(headerCharset, combined));
		headDetector.write(headDecoder.decode(combined, { stream: true }));
	}
	if (!isHtml) {
		return {
			html: "",
			finalUrl,
			contentType,
			isHtml,
			statusCode,
			markdownHeaderUrl,
			challenged,
			truncated: false,
		};
	}

	const html = createTextDecoder(detectCharset(headerCharset, combined)).decode(
		combined,
	);
	// In fast mode a cut only matters when it came before the head ended.
	const truncated = hitLimit && !headDetector?.headClosed;

	return {
		html,
		finalUrl,
		contentType,
		isHtml,
		statusCode,
		markdownHeaderUrl,
		challenged,
		truncated,
	};
}

/**
 * Whether the response says it is a bot check in place of the page. Headers
 * only: a title such as "Just a moment..." can belong to a real page.
 * Cloudflare and AWS WAF document theirs; Vercel's is what its checkpoint sends.
 */
function isBotChallenge(headers: Headers): boolean {
	const awsAction = headers.get("x-amzn-waf-action");
	return (
		headers.get("cf-mitigated") === "challenge" ||
		headers.get("x-vercel-mitigated") === "challenge" ||
		awsAction === "challenge" ||
		awsAction === "captcha"
	);
}

/**
 * Extract the first safe HTTP(S) `rel="alternate"` Markdown URL from an
 * RFC 8288 HTTP `Link` response header.
 */
function extractMarkdownLinkHeader(
	header: string | null,
	baseUrl: string,
): string | null {
	if (!header) return null;
	for (const entry of splitLinkHeader(header)) {
		const trimmed = entry.trim();
		if (!trimmed.startsWith("<")) continue;
		const closeBracket = trimmed.indexOf(">");
		if (closeBracket <= 1) continue;
		const target = trimmed.slice(1, closeBracket).trim();
		const params = parseLinkParams(trimmed.slice(closeBracket + 1));
		const relTokens = (params.get("rel") || "")
			.toLowerCase()
			.split(/\s+/)
			.filter(Boolean);
		if (!relTokens.includes("alternate")) continue;
		const type = (params.get("type") || "")
			.split(";", 1)[0]
			.trim()
			.toLowerCase();
		if (type !== "text/markdown" && type !== "text/x-markdown") continue;
		const resolved = resolveHttpUrl(target, baseUrl);
		if (resolved) return resolved;
	}
	return null;
}

function splitLinkHeader(header: string): string[] {
	const parts: string[] = [];
	let start = 0;
	let inAngle = false;
	let inQuotes = false;
	let escaped = false;
	for (let i = 0; i < header.length; i++) {
		const ch = header[i];
		if (escaped) {
			escaped = false;
			continue;
		}
		if (inQuotes) {
			if (ch === "\\") escaped = true;
			else if (ch === '"') inQuotes = false;
			continue;
		}
		if (inAngle) {
			if (ch === ">") inAngle = false;
			continue;
		}
		if (ch === "<") inAngle = true;
		else if (ch === '"') inQuotes = true;
		else if (ch === ",") {
			parts.push(header.slice(start, i));
			start = i + 1;
		}
	}
	parts.push(header.slice(start));
	return parts;
}

function parseLinkParams(raw: string): Map<string, string> {
	const params = new Map<string, string>();
	let i = 0;
	while (i < raw.length) {
		while (
			i < raw.length &&
			(raw[i] === ";" || raw[i] === " " || raw[i] === "\t")
		)
			i++;
		if (i >= raw.length) break;
		const eq = raw.indexOf("=", i);
		const semi = raw.indexOf(";", i);
		if (eq === -1 || (semi !== -1 && semi < eq)) {
			i = semi === -1 ? raw.length : semi + 1;
			continue;
		}
		const name = raw.slice(i, eq).trim().toLowerCase();
		i = eq + 1;
		while (i < raw.length && (raw[i] === " " || raw[i] === "\t")) i++;
		let value = "";
		if (raw[i] === '"') {
			i++;
			while (i < raw.length && raw[i] !== '"') {
				if (raw[i] === "\\" && i + 1 < raw.length) i++;
				value += raw[i++];
			}
			if (raw[i] === '"') i++;
			while (i < raw.length && raw[i] !== ";") i++;
		} else {
			const end = raw.indexOf(";", i);
			value = (end === -1 ? raw.slice(i) : raw.slice(i, end)).trim();
			i = end === -1 ? raw.length : end;
		}
		if (name && !params.has(name)) params.set(name, value);
	}
	return params;
}

// WHATWG MIME sniffing reads at most this many bytes (the "resource header").
const SNIFF_BYTES = 1445;

// WHATWG MIME sniffing patterns for HTML (plus <meta>, which many pages
// start with), matched case-insensitively after leading whitespace and a BOM.
const HTML_SNIFF_PATTERN =
	/^<(?:!doctype html|html|head|script|iframe|h1|div|font|table|a|style|title|b|body|br|p|meta)[\s>/]|^<!--/i;

/** true: HTML, false: not HTML, null: need more bytes. */
function sniffHtml(bytes: Uint8Array, final: boolean): boolean | null {
	let start = 0;
	if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) start = 3;
	// The first bytes of a BOM split across chunks: wait for the rest.
	else if (
		!final &&
		bytes.length < 3 &&
		bytes[0] === 0xef &&
		(bytes.length < 2 || bytes[1] === 0xbb)
	)
		return null;
	while (
		start < bytes.length &&
		(bytes[start] === 0x09 ||
			bytes[start] === 0x0a ||
			bytes[start] === 0x0c ||
			bytes[start] === 0x0d ||
			bytes[start] === 0x20)
	)
		start++;
	const head = new TextDecoder("latin1").decode(
		bytes.subarray(start, start + 16),
	);
	if (HTML_SNIFF_PATTERN.test(head)) return true;
	if (final || head.length >= 16 || (head && head[0] !== "<")) return false;
	return null;
}

function combineChunks(chunks: Uint8Array[], totalBytes: number): Uint8Array {
	if (chunks.length === 1) return chunks[0];
	const combined = new Uint8Array(totalBytes);
	let offset = 0;
	for (const chunk of chunks) {
		combined.set(chunk, offset);
		offset += chunk.length;
	}
	return combined;
}

function createTextDecoder(charset: string): TextDecoder {
	try {
		return new TextDecoder(charset, { fatal: false });
	} catch {
		// Unknown charset — fall back to utf-8
		return new TextDecoder("utf-8", { fatal: false });
	}
}

function supportedEncoding(label: string | null): string | null {
	if (!label) return null;
	try {
		return new TextDecoder(label).encoding;
	} catch {
		return null;
	}
}

function extractHeaderCharset(contentType: string): string | null {
	return contentType.match(/charset=["']?([^"'\s;]+)/i)?.[1] ?? null;
}

// How many leading bytes to scan for a <meta charset> declaration when the
// Content-Type header does not specify one (mirrors browser prescan behavior).
const CHARSET_PRESCAN_BYTES = 1024;

function detectCharset(
	headerCharset: string | null,
	bytes: Uint8Array,
): string {
	// A BOM takes precedence over HTTP and document declarations.
	// Byte order marks
	if (
		bytes.length >= 3 &&
		bytes[0] === 0xef &&
		bytes[1] === 0xbb &&
		bytes[2] === 0xbf
	)
		return "utf-8";
	if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe)
		return "utf-16le";
	if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff)
		return "utf-16be";

	if (headerCharset) return headerCharset;

	// Parse only the bounded prescan: comments and raw script/style text must
	// not masquerade as encoding declarations.
	let charset: string | null = null;
	let templateDepth = 0;
	const parser = new Parser(
		{
			onopentag(name, attrs) {
				if (name === "template") templateDepth++;
				if (templateDepth || name !== "meta") return;
				const candidate =
					attrs.charset ||
					((attrs["http-equiv"] || "").toLowerCase() === "content-type"
						? extractHeaderCharset(attrs.content || "")
						: null);
				if (!candidate) return;
				try {
					const encoding = new TextDecoder(candidate).encoding;
					// HTML meta declarations cannot switch an ASCII document to UTF-16.
					charset = encoding.startsWith("utf-16") ? "utf-8" : encoding;
					parser.pause();
				} catch {
					/* Ignore unsupported declarations and continue scanning. */
				}
			},
			onclosetag(name) {
				if (name === "template" && templateDepth) templateDepth--;
			},
		},
		{ decodeEntities: true },
	);
	parser.write(
		new TextDecoder("latin1").decode(bytes.subarray(0, CHARSET_PRESCAN_BYTES)),
	);
	if (charset) return charset;

	return "utf-8";
}
