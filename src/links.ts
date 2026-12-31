import {
	LinkpeekError,
	type LinkpeekErrorCode,
	type PreviewOptions,
	type PreviewResult,
	preview,
	validateUrl,
} from "./index.js";
import {
	createLinkLookups,
	type LinkLookups,
	type RegisteredDomain,
} from "./lookups.js";

export type { RegisteredDomain } from "./lookups.js";

/** Syntax form in which a URL was found in text or Markdown. */
export type ExtractedLinkKind = "markdown" | "autolink" | "reference" | "bare";

/** A single URL extracted from text or Markdown, with its source span. */
export interface ExtractedLink {
	/** Extracted http(s) URL. */
	url: string;
	/** Markdown link label or reference identifier when present; otherwise null. */
	label: string | null;
	/** Syntax form used in the source text. */
	kind: ExtractedLinkKind;
	/** Start UTF-16 code unit offset in the input string. */
	start: number;
	/** End UTF-16 code unit offset (exclusive) in the input string. */
	end: number;
}

/**
 * Observational verification status for a link.
 *
 * Designed to avoid false-positive "dead" verdicts on WAFs (403), rate limits
 * (429) or transient timeouts — those report `"unverifiable"`. A 200 response
 * is also `"unverifiable"` when it cannot confirm the page: a generic app shell
 * (`"generic-title"`) or a redirect to another owner of the same id
 * (`"redirected-to-other-owner"`).
 */
export type LinkCheckStatus =
	| "cited"
	| "reachable"
	| "soft-404"
	| "dead"
	| "unverifiable"
	| "blocked"
	| "not-in-sources";

/** Machine-readable evidence signals observed for a checked link. */
export type LinkSignal =
	| "title-not-found"
	| "redirected-to-root"
	| "redirected-to-error"
	| "canonical-is-root"
	/** A deep path answered with only the site's name as its title (an app shell such as Medium's or YouTube's). */
	| "generic-title"
	/** A Reddit post or X status redirected to the same id under another subreddit or author. */
	| "redirected-to-other-owner"
	/** A bot check answered instead of the site. */
	| "bot-challenge"
	| "cross-origin-redirect"
	| "punycode-host"
	| "invisible-unicode"
	| "max-links-exceeded"
	/** `checkArchive`: a missing page with no working copy in the Internet Archive, so the URL may be invented. */
	| "never-archived"
	/** `checkArchive`: the Internet Archive could not be asked, or did not answer. */
	| "archive-unknown"
	/** `checkDomainAge`: the domain was registered less than 90 days ago. */
	| "new-domain";

/** Error codes that can explain a `"blocked"` or `"unverifiable"` verdict. */
export type LinkCheckErrorCode =
	LinkpeekErrorCode | "SUSPECTED_EXFILTRATION" | "DISALLOWED_HOST";

/**
 * How `checkLinks()` handles query strings on URLs that were not present in
 * `options.sources` (to prevent server-side data exfiltration via LLM-authored
 * links like `https://attacker.tld/?d=<secret>`).
 *
 * - `"guard"` (default): block URLs whose query string looks like an exfiltration
 *   payload (sensitive parameter names, credential prefixes, long/high-entropy
 *   blobs) while allowing ordinary query parameters like `?id=12345`.
 * - `"block"`: refuse to fetch any uncited URL that has a query string.
 * - `"strip"`: strip the query string before fetching uncited URLs.
 * - `"allow"`: allow query strings on uncited URLs without inspection.
 */
export type UncitedQueryPolicy = "guard" | "block" | "strip" | "allow";

/** Options for `checkLinks()` and `checkLinksStream()`. */
export interface CheckLinksOptions {
	/**
	 * Ground-truth source URLs from retrieval or tool outputs. Extracted links
	 * matching any source are marked `"cited"` immediately in 0 ms without a
	 * network request (unless `fetch: "all"` is set).
	 */
	sources?: readonly string[];
	/**
	 * Which links may be fetched over the network (default: `"unknown"`).
	 * - `"never"`: provenance check only; uncited links return `"not-in-sources"`.
	 * - `"unknown"`: skip fetching cited links; fetch uncited links safely.
	 * - `"all"`: fetch both cited and uncited links (cited links keep `cited: true`).
	 */
	fetch?: "never" | "unknown" | "all";
	/**
	 * Policy for query strings on uncited URLs (default: `"guard"`).
	 */
	uncitedQueryPolicy?: UncitedQueryPolicy;
	/**
	 * Optional host allowlist for uncited fetches. Exact hostname (e.g.
	 * `"docs.example.com"`) or leading-dot suffix (e.g. `".example.com"` matches
	 * `example.com` and any subdomain).
	 */
	allowedHosts?: readonly string[];
	/** Maximum concurrent outbound fetches (default: 5). */
	concurrency?: number;
	/**
	 * Maximum unique links to fetch per call (default: 20). Excess unique links
	 * are returned as `"unverifiable"` with `"max-links-exceeded"` rather than
	 * fanning out unbounded outbound requests.
	 */
	maxLinks?: number;
	/** Per-link timeout in milliseconds (default: 5000). */
	timeout?: number;
	/** Maximum decoded response bytes per link (default: 30_000). */
	maxBytes?: number;
	/** Allow fetching private/internal IPs (default: false). */
	allowPrivateIPs?: boolean;
	/**
	 * Ask the Internet Archive about `dead` and `soft-404` links (default: false).
	 * A page that once worked gets an `archiveUrl`; one the archive never saw
	 * gets the signal `"never-archived"`. Sends those URLs to web.archive.org,
	 * except internal hosts and URLs that look like they carry a secret.
	 */
	checkArchive?: boolean;
	/**
	 * Look up when the domain of each fetched link was registered (default:
	 * false). Domains younger than 90 days get the signal `"new-domain"`. Sends
	 * the domain name to its registry. Some registries, such as `.de` and `.io`,
	 * publish no date.
	 */
	checkDomainAge?: boolean;
	/** Optional AbortSignal to cancel remaining checks. */
	signal?: AbortSignal;
	/** Custom `fetch` implementation passed through to `preview()`. */
	fetchImpl?: typeof globalThis.fetch;
	/** Custom preview function (for example `preview` from `linkpeek/node`). */
	previewFn?: (url: string, options?: PreviewOptions) => Promise<PreviewResult>;
	/** Additional options forwarded to `preview()`. */
	previewOptions?: Omit<
		PreviewOptions,
		"timeout" | "maxBytes" | "allowPrivateIPs" | "signal" | "fetch"
	>;
}

/** Options for `checkLinksStream()`. */
export interface CheckLinksStreamOptions extends CheckLinksOptions {
	/** Called on the side channel as soon as each unique link verdict resolves. */
	onVerdict?: (verdict: LinkCheckResult) => void;
}

/** Verification outcome for a single unique URL. */
export interface LinkCheckResult {
	/** Original URL found in the input. */
	url: string;
	/** Final URL after redirects when fetched; null if not fetched. */
	finalUrl: string | null;
	/** Observational verdict for this link. */
	status: LinkCheckStatus;
	/** True when the URL matched an entry in `options.sources`. */
	cited: boolean;
	/** HTTP status code when an HTTP response was received; otherwise null. */
	statusCode: number | null;
	/** Machine-readable error or policy block code, if any. */
	errorCode: LinkCheckErrorCode | null;
	/** Deterministic evidence signals collected for this link. */
	signals: LinkSignal[];
	/** Full `PreviewResult` when fetched and resolved; otherwise null. */
	preview: PreviewResult | null;
	/** Newest working copy in the Internet Archive, or null. Only set when `checkArchive` asked for it. */
	archiveUrl?: string | null;
	/**
	 * Registered domain of the link, or of its redirect target when that is newer;
	 * null when unknown. Only set when `checkDomainAge` asked for it.
	 */
	domain?: RegisteredDomain | null;
}

/** Aggregate result returned by `checkLinks()` and `checkLinksStream().result`. */
export interface CheckLinksResult {
	/** Unique links in first-seen order. */
	links: LinkCheckResult[];
	/** Counts broken down by `LinkCheckStatus`. */
	summary: Record<LinkCheckStatus, number>;
}

/** Return value of `checkLinksStream()`: 0-ms pass-through stream plus side-channel result promise. */
export interface CheckLinksStreamHandle {
	/** Pass-through text stream yielding every chunk immediately without blocking on network checks. */
	stream: AsyncIterable<string>;
	/** Resolves once the input stream ends and all in-flight link checks settle. */
	result: Promise<CheckLinksResult>;
}

/** Options for `rewriteLinks()`. */
export interface RewriteLinksOptions {
	/**
	 * Statuses whose links should be downgraded in the output text
	 * (default: `["dead", "soft-404"]`).
	 */
	statuses?: readonly LinkCheckStatus[];
	/**
	 * Replacement string for bare URLs or autolinks that have no label
	 * (default: `""`).
	 */
	bareReplacement?: string;
}

/** Options for `sanitizeForAgent()`. */
export interface SanitizeForAgentOptions {
	/** Maximum character length for `title` (default: 200). */
	maxTitleLength?: number;
	/** Maximum character length for `description` (default: 400). */
	maxDescriptionLength?: number;
	/** Maximum character length for `siteName` and `author` (default: 120). */
	maxShortFieldLength?: number;
}

/** Compact, hygiene-cleaned metadata payload explicitly tagged as untrusted external data. */
export interface AgentPreview {
	/** Explicit marker reminding downstream prompts/tools that values originate from untrusted remote pages. */
	untrustedExternalMetadata: true;
	/** Final fetched URL. */
	url: string;
	/** Canonical URL. */
	canonicalUrl: string;
	/** HTTP status code of the fetched response. */
	statusCode: number;
	/** Hygiene-cleaned, length-capped page title. */
	title: string | null;
	/** Hygiene-cleaned, length-capped page description. */
	description: string | null;
	/** Hygiene-cleaned, length-capped site name. */
	siteName: string | null;
	/** Hygiene-cleaned, length-capped author. */
	author: string | null;
	/** Preview image URL (http/https only). */
	image: string | null;
	/** Declared favicon URL (http/https only). */
	favicon: string | null;
	/** Open Graph media type. */
	mediaType: string;
	/** Publication date string when present. */
	publishedDate: string | null;
	/** Discovered Markdown alternate URL when declared by the page. */
	markdownUrl: string | null;
	/** True when a bot check answered instead of the site, so there is no metadata. */
	challenged: boolean;
	/** True when `maxBytes` cut the head before completion. */
	truncated: boolean;
	/** Hygiene signals detected while cleaning the metadata. */
	signals: LinkSignal[];
}

const DEFAULT_CONCURRENCY = 5;
const DEFAULT_MAX_LINKS = 20;
const DEFAULT_LINK_TIMEOUT = 5_000;
const DEFAULT_MAX_BYTES = 30_000;
const NEW_DOMAIN_MS = 90 * 24 * 60 * 60 * 1000;

const SENSITIVE_QUERY_KEYS = new Set([
	"d",
	"data",
	"payload",
	"secret",
	"token",
	"key",
	"apikey",
	"api_key",
	"api-key",
	"password",
	"passwd",
	"pwd",
	"auth",
	"authorization",
	"cookie",
	"cookies",
	"session",
	"sessionid",
	"jwt",
	"bearer",
	"credential",
	"credentials",
	"private",
	"exfil",
	"leak",
]);

const CREDENTIAL_PREFIXES = [
	"sk-",
	"sk_",
	"pk_",
	"ghp_",
	"gho_",
	"github_pat_",
	"xoxb-",
	"xoxp-",
	"akia",
	"aiza",
	"eyj",
];

// Anchored 404/not-found title patterns that avoid matching editorial articles
// *about* 404 pages (e.g. "How to design a great 404 page").
const SOFT_404_TITLE_PATTERN =
	/^(?:error\s+)?404\b|\b404\s*(?:error|not\s+found|[-–—|:]|$)|\b(?:page|file|document|article|post|resource|content|item)\s+(?:not\s+found|could\s+not\s+be\s+found|cannot\s+be\s+found|doesn['’]t\s+exist|does\s+not\s+exist)\b|^not\s+found(?:\s*[-–—|:]|\s*$)|\bseite\s+nicht\s+gefunden\b|\bpage\s+introuvable\b|\bp[aá]gina\s+no\s+encontrada\b/i;

const ERROR_REDIRECT_PATH_PATTERN =
	/^\/(?:404(?:\.html?)?|not[-_]?found|page[-_]?not[-_]?found|error(?:\/404)?)\/?$/i;

const DNS_NOT_FOUND_CODES = new Set([
	"ENOTFOUND",
	"EAI_NONAME",
	"NXDOMAIN",
	"ERR_NAME_NOT_RESOLVED",
]);

/**
 * Extract http(s) links from Markdown or plain text while skipping fenced code
 * blocks and inline code spans.
 */
export function extractLinks(text: string): ExtractedLink[] {
	const results: ExtractedLink[] = [];
	const len = text.length;
	let i = 0;
	let atLineStart = true;
	let fenceChar = "";
	let fenceLen = 0;
	let index: TextIndex | null = null;

	while (i < len) {
		// Handle fenced code blocks at line starts (up to 3 leading spaces).
		if (atLineStart) {
			let j = i;
			let spaces = 0;
			while (j < len && text[j] === " " && spaces < 3) {
				j++;
				spaces++;
			}
			const ch = text[j];
			if (ch === "`" || ch === "~") {
				let run = 0;
				while (j + run < len && text[j + run] === ch) run++;
				if (run >= 3) {
					const lineEnd = nextLineStart(text, j + run);
					if (!fenceChar) {
						// Backtick info strings cannot contain backticks in CommonMark.
						const info = text.slice(j + run, lineEnd);
						if (ch === "~" || !info.includes("`")) {
							fenceChar = ch;
							fenceLen = run;
							i = lineEnd;
							atLineStart = true;
							continue;
						}
					} else if (
						ch === fenceChar &&
						run >= fenceLen &&
						text.slice(j + run, lineEnd).trim() === ""
					) {
						fenceChar = "";
						fenceLen = 0;
						i = lineEnd;
						atLineStart = true;
						continue;
					}
				}
			}

			if (fenceChar) {
				i = nextLineStart(text, i);
				atLineStart = true;
				continue;
			}

			// Markdown reference-style definition: [id]: https://...
			if (text[j] === "[") {
				const ref = matchReferenceDefinition(text, j);
				if (ref) {
					results.push(ref);
					i = ref.end;
					atLineStart = i < len && text[i - 1] === "\n";
					continue;
				}
			}
		}

		const ch = text[i];
		if (ch === "\n") {
			i++;
			atLineStart = true;
			continue;
		}
		atLineStart = false;

		// Skip inline code spans (`...`).
		if (ch === "`") {
			index ??= buildTextIndex(text);
			i = index.codeEnd[i];
			continue;
		}

		// Markdown inline link: [label](url)
		if (ch === "[") {
			index ??= buildTextIndex(text);
			const md = matchMarkdownLink(text, i, index);
			if (md) {
				if (md.url) results.push(md.link);
				i = md.nextIndex;
				continue;
			}
		}

		// Angle-bracket autolink: <https://...>
		if (ch === "<") {
			const auto = matchAutolink(text, i);
			if (auto) {
				results.push(auto);
				i = auto.end;
				continue;
			}
		}

		// Bare http:// or https:// URL
		if (
			(ch === "h" || ch === "H") &&
			(startsWithAscii(text, i, "https://") ||
				startsWithAscii(text, i, "http://"))
		) {
			const bare = matchBareUrl(text, i);
			if (bare) {
				results.push(bare);
				i = bare.end;
				continue;
			}
		}

		i++;
	}

	return results;
}

/**
 * Verify links extracted from text or supplied as a URL list.
 *
 * Uses provenance-first matching (0 ms for cited sources), guards against
 * server-side data exfiltration on uncited query strings, detects `<head>`
 * soft-404s, and separates `"dead"` from `"unverifiable"` (e.g. 403 WAFs).
 */
export async function checkLinks(
	input: string | readonly string[],
	options: CheckLinksOptions = {},
): Promise<CheckLinksResult> {
	const rawUrls =
		typeof input === "string"
			? extractLinks(input).map((entry) => entry.url)
			: [...input];

	const uniqueUrls: string[] = [];
	const seen = new Set<string>();
	for (const url of rawUrls) {
		if (!seen.has(url)) {
			seen.add(url);
			uniqueUrls.push(url);
		}
	}

	const checker = createLinkChecker(options);
	const results = new Array<LinkCheckResult>(uniqueUrls.length);

	await Promise.all(
		uniqueUrls.map(async (url, index) => {
			results[index] = await checker.check(url);
		}),
	);

	return buildCheckLinksResult(results);
}

/**
 * Verify links in a live LLM text stream with 0 ms pass-through latency.
 *
 * Every incoming chunk is yielded immediately on `handle.stream`. As soon as a
 * URL finishes streaming (even across arbitrary chunk boundaries, while
 * skipping code fences), it is verified in parallel on a side channel.
 */
export function checkLinksStream(
	input: AsyncIterable<string> | ReadableStream<string>,
	options: CheckLinksStreamOptions = {},
): CheckLinksStreamHandle {
	const checker = createLinkChecker(options);
	const seen = new Set<string>();
	const orderedTasks: Promise<LinkCheckResult>[] = [];

	let resolveResult!: (value: CheckLinksResult) => void;
	let rejectResult!: (reason?: unknown) => void;
	const result = new Promise<CheckLinksResult>((resolve, reject) => {
		resolveResult = resolve;
		rejectResult = reject;
	});

	const scheduleUrl = (url: string) => {
		if (seen.has(url)) return;
		seen.add(url);
		const task = checker.check(url).then((verdict) => {
			options.onVerdict?.(verdict);
			return verdict;
		});
		orderedTasks.push(task);
	};

	const sourceIterable = toAsyncIterable(input);

	const stream: AsyncIterable<string> = {
		async *[Symbol.asyncIterator]() {
			let accumulated = "";
			let settled = false;
			try {
				for await (const chunk of sourceIterable) {
					accumulated += chunk;
					// Only dispatch links whose span ends strictly before the tail so a
					// bare URL split across chunks is not checked prematurely.
					const extracted = extractLinks(accumulated);
					for (const link of extracted) {
						if (isSettledInStream(accumulated, link)) {
							scheduleUrl(link.url);
						}
					}
					yield chunk;
				}
				// Stream ended: flush any trailing URLs at EOF, and settle `result`
				// without holding the text stream open.
				for (const link of extractLinks(accumulated)) {
					scheduleUrl(link.url);
				}
				settled = true;
				void Promise.all(orderedTasks).then(
					(verdicts) => resolveResult(buildCheckLinksResult(verdicts)),
					(err) => rejectResult(err),
				);
			} catch (error) {
				settled = true;
				rejectResult(error);
				throw error;
			} finally {
				// If the consumer broke out of `for await` early, still settle `result`.
				if (!settled) {
					void Promise.all(orderedTasks).then(
						(verdicts) => resolveResult(buildCheckLinksResult(verdicts)),
						(err) => rejectResult(err),
					);
				}
			}
		},
	};

	return { stream, result };
}

/**
 * Explicitly downgrade failed links in finalized Markdown/text output while
 * preserving prose, code blocks, reachable links, and unverifiable (e.g. 403
 * WAF) links.
 */
export function rewriteLinks(
	text: string,
	results: readonly LinkCheckResult[],
	options: RewriteLinksOptions = {},
): string {
	const targetStatuses = new Set<LinkCheckStatus>(
		options.statuses ?? ["dead", "soft-404"],
	);
	const bareReplacement = options.bareReplacement ?? "";
	const statusByUrl = new Map<string, LinkCheckStatus>();
	for (const entry of results) {
		statusByUrl.set(entry.url, entry.status);
	}

	const extracted = extractLinks(text);
	if (extracted.length === 0) return text;

	let output = "";
	let copiedTo = 0;
	for (const link of extracted) {
		const status = statusByUrl.get(link.url);
		if (!status || !targetStatuses.has(status)) continue;

		let replacement: string;
		if (link.kind === "markdown") {
			replacement = link.label ?? "";
		} else if (link.kind === "reference") {
			replacement = "";
		} else {
			replacement = bareReplacement;
		}
		output += text.slice(copiedTo, link.start) + replacement;
		copiedTo = link.end;
	}

	return output + text.slice(copiedTo);
}

/**
 * Clean remote `PreviewResult` text fields for LLM context: strips ASCII
 * control characters, Unicode bidi overrides, zero-width characters, and
 * invisible Unicode Tag Block characters (U+E0000–U+E007F), caps text lengths,
 * and tags the payload as untrusted external metadata.
 */
export function sanitizeForAgent(
	result: PreviewResult,
	options: SanitizeForAgentOptions = {},
): AgentPreview {
	const maxTitle = options.maxTitleLength ?? 200;
	const maxDescription = options.maxDescriptionLength ?? 400;
	const maxShort = options.maxShortFieldLength ?? 120;
	const signals = new Set<LinkSignal>();

	const cleanField = (value: string | null, maxLen: number): string | null => {
		if (!value) return null;
		const { cleaned, strippedInvisible } = stripUnsafeUnicode(value);
		if (strippedInvisible) signals.add("invisible-unicode");
		const trimmed = cleaned.trim();
		if (!trimmed) return null;
		return trimmed.length > maxLen ? trimmed.slice(0, maxLen) : trimmed;
	};

	const host = safeHostname(result.url);
	if (isPunycodeHost(host)) signals.add("punycode-host");

	return {
		untrustedExternalMetadata: true,
		url: result.url,
		canonicalUrl: result.canonicalUrl,
		statusCode: result.statusCode,
		title: cleanField(result.title, maxTitle),
		description: cleanField(result.description, maxDescription),
		siteName: cleanField(result.siteName, maxShort),
		author: cleanField(result.author, maxShort),
		image: result.image,
		favicon: result.favicon,
		mediaType: result.mediaType,
		publishedDate: result.publishedDate,
		markdownUrl: result.markdownUrl,
		challenged: result.challenged,
		truncated: result.truncated,
		signals: [...signals],
	};
}

// ── Internal checker & concurrency limiter ──

interface LinkChecker {
	check(url: string): Promise<LinkCheckResult>;
}

function createLinkChecker(options: CheckLinksOptions): LinkChecker {
	const fetchMode = options.fetch ?? "unknown";
	const queryPolicy = options.uncitedQueryPolicy ?? "guard";
	const concurrency = Math.max(
		1,
		Math.floor(options.concurrency ?? DEFAULT_CONCURRENCY),
	);
	const maxLinks = Math.max(
		0,
		Math.floor(options.maxLinks ?? DEFAULT_MAX_LINKS),
	);
	const timeout = options.timeout ?? DEFAULT_LINK_TIMEOUT;
	const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
	const allowPrivateIPs = options.allowPrivateIPs === true;
	const previewFn = options.previewFn ?? preview;
	const allowedHosts = options.allowedHosts
		? options.allowedHosts.map((h) => h.trim().toLowerCase()).filter(Boolean)
		: null;

	const citedSet = new Set<string>();
	for (const source of options.sources ?? []) {
		const normalized = normalizeForProvenance(source);
		if (normalized) citedSet.add(normalized);
	}

	const lookups =
		options.checkArchive || options.checkDomainAge
			? createLinkLookups(options.fetchImpl, options.signal)
			: null;

	let active = 0;
	let fetchedCount = 0;
	const queue: (() => void)[] = [];

	const acquire = async (): Promise<void> => {
		if (active < concurrency) {
			active++;
			return;
		}
		await new Promise<void>((resolve) => {
			queue.push(() => {
				active++;
				resolve();
			});
		});
	};

	const release = () => {
		active--;
		const next = queue.shift();
		if (next) next();
	};

	return {
		async check(rawUrl: string): Promise<LinkCheckResult> {
			const signals: LinkSignal[] = [];
			const normalized = normalizeForProvenance(rawUrl);
			const cited = normalized !== null && citedSet.has(normalized);

			const host = safeHostname(rawUrl);
			if (isPunycodeHost(host)) addSignal(signals, "punycode-host");

			if (cited && fetchMode !== "all") {
				return {
					url: rawUrl,
					finalUrl: null,
					status: "cited",
					cited: true,
					statusCode: null,
					errorCode: null,
					signals,
					preview: null,
				};
			}

			if (!cited && fetchMode === "never") {
				return {
					url: rawUrl,
					finalUrl: null,
					status: "not-in-sources",
					cited: false,
					statusCode: null,
					errorCode: null,
					signals,
					preview: null,
				};
			}

			// Validate URL and SSRF policy BEFORE any host/exfil/network step.
			try {
				validateUrl(rawUrl, allowPrivateIPs);
			} catch (err) {
				const code =
					err instanceof LinkpeekError ? err.code : ("INVALID_URL" as const);
				return {
					url: rawUrl,
					finalUrl: null,
					status: "blocked",
					cited,
					statusCode: null,
					errorCode: code,
					signals,
					preview: null,
				};
			}

			const parsed = new URL(rawUrl);

			// Host allowlist applies to uncited fetches.
			if (
				!cited &&
				allowedHosts &&
				!matchesAllowedHost(parsed.hostname, allowedHosts)
			) {
				return {
					url: rawUrl,
					finalUrl: null,
					status: "blocked",
					cited: false,
					statusCode: null,
					errorCode: "DISALLOWED_HOST",
					signals,
					preview: null,
				};
			}

			// Anti-exfiltration guard on uncited URLs (query strings and credential-bearing path segments).
			let fetchTarget = rawUrl;
			if (!cited && queryPolicy !== "allow") {
				if (queryPolicy === "guard" && hasCredentialInPath(parsed.pathname)) {
					return {
						url: rawUrl,
						finalUrl: null,
						status: "blocked",
						cited: false,
						statusCode: null,
						errorCode: "SUSPECTED_EXFILTRATION",
						signals,
						preview: null,
					};
				}
				if (parsed.search.length > 1) {
					if (queryPolicy === "block") {
						return {
							url: rawUrl,
							finalUrl: null,
							status: "blocked",
							cited: false,
							statusCode: null,
							errorCode: "SUSPECTED_EXFILTRATION",
							signals,
							preview: null,
						};
					}
					if (queryPolicy === "strip") {
						const stripped = new URL(parsed.href);
						stripped.search = "";
						fetchTarget = stripped.href;
					} else if (looksLikeExfiltration(parsed)) {
						return {
							url: rawUrl,
							finalUrl: null,
							status: "blocked",
							cited: false,
							statusCode: null,
							errorCode: "SUSPECTED_EXFILTRATION",
							signals,
							preview: null,
						};
					}
				}
			}

			if (fetchedCount >= maxLinks) {
				signals.push("max-links-exceeded");
				return {
					url: rawUrl,
					finalUrl: null,
					status: "unverifiable",
					cited,
					statusCode: null,
					errorCode: null,
					signals,
					preview: null,
				};
			}
			fetchedCount++;

			await acquire();
			try {
				const verdict = await fetchVerdict(rawUrl, fetchTarget, cited, signals);
				if (lookups) {
					await addLookups(verdict, fetchTarget, lookups, options);
					options.signal?.throwIfAborted();
				}
				return verdict;
			} finally {
				release();
			}
		},
	};

	async function fetchVerdict(
		rawUrl: string,
		fetchTarget: string,
		cited: boolean,
		signals: LinkSignal[],
	): Promise<LinkCheckResult> {
		const parsed = new URL(rawUrl);
		try {
			const result = await previewFn(fetchTarget, {
				...options.previewOptions,
				timeout,
				maxBytes,
				allowPrivateIPs,
				signal: options.signal,
				fetch: options.fetchImpl,
			});

			if (safeOrigin(result.url) !== parsed.origin) {
				addSignal(signals, "cross-origin-redirect");
			}
			if (
				hasUnsafeUnicode(result.title) ||
				hasUnsafeUnicode(result.description)
			) {
				addSignal(signals, "invisible-unicode");
			}

			const status = classifyHttpResult(parsed, result, signals);
			return {
				url: rawUrl,
				finalUrl: result.url,
				status,
				cited,
				statusCode: result.statusCode,
				errorCode: null,
				signals,
				preview: result,
			};
		} catch (err) {
			if (options.signal?.aborted) throw err;
			return classifyFetchError(rawUrl, cited, signals, err);
		}
	}
}

/** Add what the archive and the domain registry know to a finished verdict. */
async function addLookups(
	verdict: LinkCheckResult,
	fetchedUrl: string,
	lookups: LinkLookups,
	options: CheckLinksOptions,
): Promise<void> {
	const missing = verdict.status === "dead" || verdict.status === "soft-404";
	const answered = verdict.statusCode !== null;

	const [archived, domain] = await Promise.all([
		options.checkArchive && missing
			? askArchive(fetchedUrl, lookups)
			: undefined,
		options.checkDomainAge && answered
			? newestDomain([fetchedUrl, verdict.finalUrl ?? fetchedUrl], lookups)
			: undefined,
	]);

	if (archived !== undefined) {
		verdict.archiveUrl = archived?.url ?? null;
		if (!archived) addSignal(verdict.signals, "archive-unknown");
		else if (!archived.url) addSignal(verdict.signals, "never-archived");
	}
	if (domain !== undefined) {
		verdict.domain = domain;
		if (domain && Date.now() - Date.parse(domain.registeredAt) < NEW_DOMAIN_MS)
			addSignal(verdict.signals, "new-domain");
	}
}

async function askArchive(rawUrl: string, lookups: LinkLookups) {
	const url = new URL(rawUrl);
	// Cited links and `uncitedQueryPolicy: "allow"` skip the guard before the
	// fetch, but a secret still must not reach a third party.
	if (hasCredentialInPath(url.pathname) || looksLikeExfiltration(url))
		return null;
	url.hash = "";
	return await lookups.archive(url.href);
}

/** A redirect can lead from an old domain to a new one, so the newest counts. */
async function newestDomain(
	urls: readonly string[],
	lookups: LinkLookups,
): Promise<RegisteredDomain | null> {
	const hosts = new Set(urls.map((url) => new URL(url).hostname));
	const found = await Promise.all([...hosts].map((h) => lookups.domain(h)));
	return found.reduce(
		(newest, domain) =>
			domain && (!newest || domain.registeredAt > newest.registeredAt)
				? domain
				: newest,
		null,
	);
}

function classifyHttpResult(
	requested: URL,
	result: PreviewResult,
	signals: LinkSignal[],
): LinkCheckStatus {
	// Checked first: AWS WAF sends its challenge with a 202.
	if (result.challenged) {
		addSignal(signals, "bot-challenge");
		return "unverifiable";
	}
	const code = result.statusCode;
	if (code === 404 || code === 410) return "dead";
	if (code >= 200 && code < 400) {
		const soft404Signals = detectSoft404Signals(requested, result);
		if (soft404Signals.length > 0) {
			for (const sig of soft404Signals) addSignal(signals, sig);
			return "soft-404";
		}
		// The page exists, but a single GET cannot confirm it is the one the link claims
		const genericTitle = hasGenericTitle(requested, result);
		const otherOwner = redirectedToOtherOwner(requested, result.url);
		if (genericTitle) addSignal(signals, "generic-title");
		if (otherOwner) addSignal(signals, "redirected-to-other-owner");
		return genericTitle || otherOwner ? "unverifiable" : "reachable";
	}
	return "unverifiable";
}

function classifyFetchError(
	rawUrl: string,
	cited: boolean,
	signals: LinkSignal[],
	err: unknown,
): LinkCheckResult {
	if (err instanceof LinkpeekError) {
		if (
			err.code === "PRIVATE_NETWORK_BLOCKED" ||
			err.code === "INVALID_URL" ||
			err.code === "UNSUPPORTED_PROTOCOL" ||
			err.code === "SENSITIVE_HEADER"
		) {
			return {
				url: rawUrl,
				finalUrl: null,
				status: "blocked",
				cited,
				statusCode: null,
				errorCode: err.code,
				signals,
				preview: null,
			};
		}
		if (err.code === "FETCH_FAILED" && isDnsNotFoundError(err)) {
			return {
				url: rawUrl,
				finalUrl: null,
				status: "dead",
				cited,
				statusCode: null,
				errorCode: err.code,
				signals,
				preview: null,
			};
		}
		return {
			url: rawUrl,
			finalUrl: null,
			status: "unverifiable",
			cited,
			statusCode: null,
			errorCode: err.code,
			signals,
			preview: null,
		};
	}

	if (isDnsNotFoundError(err)) {
		return {
			url: rawUrl,
			finalUrl: null,
			status: "dead",
			cited,
			statusCode: null,
			errorCode: "FETCH_FAILED",
			signals,
			preview: null,
		};
	}

	return {
		url: rawUrl,
		finalUrl: null,
		status: "unverifiable",
		cited,
		statusCode: null,
		errorCode: "FETCH_FAILED",
		signals,
		preview: null,
	};
}

function detectSoft404Signals(
	requested: URL,
	result: PreviewResult,
): LinkSignal[] {
	const found: LinkSignal[] = [];
	const requestedHasDeepPath = hasNonRootPath(requested.pathname);

	if (result.title && SOFT_404_TITLE_PATTERN.test(result.title.trim())) {
		found.push("title-not-found");
	}

	if (!requestedHasDeepPath) return found;

	const finalParsed = safeParseUrl(result.url);
	if (finalParsed) {
		const sameSite =
			stripWww(finalParsed.hostname) === stripWww(requested.hostname);
		if (sameSite && !hasNonRootPath(finalParsed.pathname)) {
			found.push("redirected-to-root");
		} else if (ERROR_REDIRECT_PATH_PATTERN.test(finalParsed.pathname)) {
			found.push("redirected-to-error");
		}
	}

	const canonicalParsed = safeParseUrl(result.canonicalUrl);
	if (
		canonicalParsed &&
		!found.includes("redirected-to-root") &&
		stripWww(canonicalParsed.hostname) === stripWww(requested.hostname) &&
		!hasNonRootPath(canonicalParsed.pathname)
	) {
		found.push("canonical-is-root");
	}

	return found;
}

// en, en-US, es-419, zh-Hans, zh-Hant-TW; not slugs like ai-blog
const LOCALE_SEGMENT_PATTERN =
	/^[a-z]{2}(?:[-_](?:hans|hant))?(?:[-_](?:[a-z]{2}|\d{3}))?$/i;
// Runs on a trimmed title; fixed-width, so it stays linear on long titles.
const STRAY_SEPARATOR_PATTERN = /^[-–—|:·]|[-–—|:·]$/;
// Shells whose title is the brand plus a tagline. A general "Brand - text" rule
// also matched real docs without a description ("curl - How To Use").
const KNOWN_SHELL_TITLES = new Set(["reddit - the heart of the internet"]);
// Site names that say what the page is, not whose it is ("Docs" on redis.io)
const GENERIC_SITE_NAMES = new Set([
	"blog",
	"community",
	"docs",
	"documentation",
	"forum",
	"help",
	"home",
	"news",
	"support",
	"wiki",
]);
// Second-level labels that are part of the suffix (co.uk, com.au, js.org), not the brand
const SUFFIX_LABELS = new Set([
	"ac",
	"co",
	"com",
	"edu",
	"gov",
	"js",
	"ne",
	"net",
	"or",
	"org",
]);

/**
 * Sites like Medium, YouTube and Reddit answer any deep path with 200 and a
 * generic shell when the content does not exist (or is not served to bots).
 * Fires when the title is the site's name with no description ("Medium"), the
 * name with a stray separator ("- YouTube"), or a known shell title with no
 * description ("Reddit - The heart of the internet"). Locale roots like /en-US/
 * are left alone, and so is a truncated head titled with just the name.
 */
function hasGenericTitle(requested: URL, result: PreviewResult): boolean {
	const title = result.title?.trim();
	if (!title) return false;
	const segments = requested.pathname.split("/").filter(Boolean);
	if (segments.length === 0) return false;
	// A redirect to a homepage (e.g. /blog → blog.example.com/) is not a shell
	if (!hasNonRootPath(safeParseUrl(result.url)?.pathname ?? "/")) return false;
	if (
		requested.search.length <= 1 &&
		segments.length <= 2 &&
		segments.every((segment) => LOCALE_SEGMENT_PATTERN.test(segment))
	) {
		return false;
	}

	const noDescription = !result.description && !result.truncated;
	if (KNOWN_SHELL_TITLES.has(title.toLowerCase())) return noDescription;
	if (!brandNames(requested, result).has(compactText(title))) return false;
	return noDescription || STRAY_SEPARATOR_PATTERN.test(title);
}

/** The site's name and its host's main label, compacted ("Medium", "reddit"). */
function brandNames(requested: URL, result: PreviewResult): Set<string> {
	const brands = new Set<string>();
	const siteName = result.siteName.trim();
	// May be the hostname fallback ("reddit.com"); its compact form is harmless
	if (siteName && !GENERIC_SITE_NAMES.has(compactText(siteName))) {
		brands.add(compactText(siteName));
	}
	for (const hostname of [
		requested.hostname,
		safeParseUrl(result.url)?.hostname,
	]) {
		const label = hostnameBrand(hostname);
		if (label) brands.add(label);
	}
	brands.delete("");
	return brands;
}

function hostnameBrand(hostname: string | undefined): string | null {
	if (!hostname) return null;
	if (/^[\d.]+$/.test(hostname) || hostname.includes(":")) return null;
	const labels = hostname.toLowerCase().replace(/\.$/, "").split(".");
	if (labels.length < 2) return null;
	let label = labels[labels.length - 2];
	// ...but not onto www (www.gov.uk)
	if (
		SUFFIX_LABELS.has(label) &&
		labels.length >= 3 &&
		labels[labels.length - 3] !== "www"
	) {
		label = labels[labels.length - 3];
	}
	return compactText(label);
}

function compactText(text: string): string {
	return text
		.normalize("NFKC")
		.toLowerCase()
		.replace(/[^\p{L}\p{M}\p{N}]+/gu, "");
}

/**
 * Reddit post ids and X status ids are global: a made-up subreddit or author
 * with a real id redirects to the real owner's page, which has nothing to do
 * with the claim the link was written for.
 */
function redirectedToOtherOwner(requested: URL, finalUrl: string): boolean {
	const final = safeParseUrl(finalUrl);
	if (!final) return false;
	const site = sameSiteHost(requested.hostname);
	if (site !== sameSiteHost(final.hostname)) return false;
	// Both sites route these paths case-insensitively
	const from = requested.pathname.toLowerCase().split("/").filter(Boolean);
	const to = final.pathname.toLowerCase().split("/").filter(Boolean);
	const same = (a: string | undefined, b: string | undefined) =>
		a !== undefined && a === b;

	if (site === "reddit.com") {
		// /r/<subreddit>/comments/<id>/...
		return (
			from[0] === "r" &&
			to[0] === "r" &&
			from[2] === "comments" &&
			to[2] === "comments" &&
			same(from[3], to[3]) &&
			!same(from[1], to[1]) &&
			!["all", "popular"].includes(from[1] ?? "")
		);
	}
	if (site === "x.com") {
		// /<author>/status/<id>; /i/status/<id> and /web/status/<id> are share links,
		// and x.com/@jack/status/20 is the same author as /jack/status/20
		const author = (segment: string | undefined) => segment?.replace(/^@/, "");
		return (
			from[1] === "status" &&
			to[1] === "status" &&
			same(from[2], to[2]) &&
			!same(author(from[0]), author(to[0])) &&
			!["i", "web"].includes(from[0] ?? "")
		);
	}
	return false;
}

function sameSiteHost(hostname: string): string {
	const host = hostname
		.toLowerCase()
		.replace(/\.$/, "")
		.replace(/^(?:www|m|mobile|old|new|np|sh|amp|i)\./, "");
	return host === "twitter.com" ? "x.com" : host;
}

// ── Anti-exfiltration heuristics ──

function hasCredentialInPath(pathname: string): boolean {
	for (const rawSegment of pathname.split("/")) {
		if (!rawSegment) continue;
		const segment = rawSegment.toLowerCase();
		for (const prefix of CREDENTIAL_PREFIXES) {
			if (segment.startsWith(prefix) && rawSegment.length >= 16) return true;
		}
	}
	return false;
}

function looksLikeExfiltration(url: URL): boolean {
	if (url.search.length > 200) return true;

	for (const [rawKey, rawValue] of url.searchParams.entries()) {
		const key = rawKey.trim().toLowerCase();
		const value = rawValue.trim();
		if (!value) continue;

		const lowerVal = value.toLowerCase();
		for (const prefix of CREDENTIAL_PREFIXES) {
			if (lowerVal.startsWith(prefix) && value.length >= 16) return true;
		}

		// Sensitive parameter name with a non-trivial value.
		if (SENSITIVE_QUERY_KEYS.has(key) && value.length >= 8) {
			return true;
		}

		// Long opaque base64/base64url/hex payload in any query parameter.
		if (value.length >= 32 && looksHighEntropyToken(value)) {
			return true;
		}
	}

	return false;
}

function looksHighEntropyToken(value: string): boolean {
	// Reject natural multi-word prose with spaces or hyphens as common slugs.
	if (/\s/.test(value)) return false;
	if (!/^[A-Za-z0-9+/_=-]+$/.test(value)) return false;
	let hasUpper = false;
	let hasLower = false;
	let hasDigit = false;
	const distinct = new Set<string>();
	for (let i = 0; i < value.length; i++) {
		const ch = value[i];
		distinct.add(ch);
		if (ch >= "A" && ch <= "Z") hasUpper = true;
		else if (ch >= "a" && ch <= "z") hasLower = true;
		else if (ch >= "0" && ch <= "9") hasDigit = true;
	}
	// Hex blobs (e.g. 32+ hex chars) or mixed-case/alphanumeric base64 payloads.
	const isHex = /^[0-9a-fA-F]{32,}$/.test(value);
	if (isHex && distinct.size >= 10) return true;
	const classes = Number(hasUpper) + Number(hasLower) + Number(hasDigit);
	return classes >= 2 && distinct.size >= 14;
}

// ── Unicode hygiene ──

function isUnsafeCodePoint(cp: number): boolean {
	// ASCII control chars (keep tab/LF/CR handled by whitespace, strip C0/C1)
	if (cp <= 0x1f || (cp >= 0x7f && cp <= 0x9f)) return true;
	// Zero-width characters & BOM
	if ((cp >= 0x200b && cp <= 0x200f) || cp === 0xfeff) return true;
	// Unicode bidi embedding/override/isolate controls
	if ((cp >= 0x202a && cp <= 0x202e) || (cp >= 0x2066 && cp <= 0x2069))
		return true;
	// Unicode Tag Block (U+E0000–U+E007F), commonly abused for invisible prompt injection
	if (cp >= 0xe0000 && cp <= 0xe007f) return true;
	return false;
}

function hasUnsafeUnicode(value: string | null | undefined): boolean {
	if (!value) return false;
	for (const ch of value) {
		const cp = ch.codePointAt(0);
		if (cp !== undefined && isUnsafeCodePoint(cp)) return true;
	}
	return false;
}

function stripUnsafeUnicode(value: string): {
	cleaned: string;
	strippedInvisible: boolean;
} {
	let out = "";
	let strippedInvisible = false;
	for (const ch of value) {
		const cp = ch.codePointAt(0);
		if (cp !== undefined && isUnsafeCodePoint(cp)) {
			strippedInvisible = true;
			continue;
		}
		out += ch;
	}
	return { cleaned: out, strippedInvisible };
}

// ── Link extraction helpers ──

function nextLineStart(text: string, from: number): number {
	const nl = text.indexOf("\n", from);
	return nl === -1 ? text.length : nl + 1;
}

/**
 * Answers, for every offset, the questions the link scanner asks repeatedly.
 * Without it, each unclosed `[`, `(` or backtick would scan the rest of the
 * text again, which takes quadratic time.
 */
interface TextIndex {
	/** For a backtick: the offset after its code span, or after its run when unclosed. */
	codeEnd: Int32Array;
	/** The first unmatched `]` in the same paragraph, skipping escapes and code; -1 if none. */
	labelEnd: Int32Array;
	/** The first whitespace or unmatched `)`, or the end of the text. */
	destinationEnd: Int32Array;
	/** Parsed `(destination "title")` parts by the offset of the `]` before them. */
	targets: Map<number, LinkTarget | null>;
	/** Offsets of the closing `)` by the offset where the destination ended; -1 if none. */
	closings: Map<number, number>;
}

interface LinkTarget {
	rawUrl: string;
	end: number;
}

/** Fill the index from right to left, so every entry builds on later ones. */
function buildTextIndex(text: string): TextIndex {
	const len = text.length;
	const codeEnd = new Int32Array(len);
	const labelEnd = new Int32Array(len + 1);
	const destinationEnd = new Int32Array(len + 1);
	labelEnd[len] = -1;
	destinationEnd[len] = len;
	// Start of the nearest complete backtick run to the right, by run length.
	const nextRun = new Map<number, number>();
	let runEnd = len;

	for (let i = len - 1; i >= 0; i--) {
		const ch = text[i];

		if (ch === "`") {
			if (text[i + 1] !== "`") runEnd = i + 1;
			const run = runEnd - i;
			const close = nextRun.get(run);
			codeEnd[i] = close === undefined ? runEnd : close + run;
			if (text[i - 1] !== "`") nextRun.set(run, i);
		}

		if (ch === "]") {
			labelEnd[i] = i;
		} else if (ch === "\n" && text[i + 1] === "\n") {
			labelEnd[i] = -1;
		} else if (ch === "[") {
			const nested = labelEnd[i + 1];
			labelEnd[i] = nested === -1 ? -1 : labelEnd[nested + 1];
		} else if (ch === "`") {
			labelEnd[i] = labelEnd[codeEnd[i]];
		} else {
			labelEnd[i] = labelEnd[ch === "\\" && i + 1 < len ? i + 2 : i + 1];
		}

		if (ch === ")" || isWhitespace(ch)) {
			destinationEnd[i] = i;
		} else {
			const next = destinationEnd[i + 1];
			destinationEnd[i] =
				ch === "(" && text[next] === ")" ? destinationEnd[next + 1] : next;
		}
	}

	return {
		codeEnd,
		labelEnd,
		destinationEnd,
		targets: new Map(),
		closings: new Map(),
	};
}

/**
 * Find the `>` that closes an angle-bracket destination. As in CommonMark, the
 * destination cannot contain a line break or another `<`.
 */
function findClosingAngle(text: string, from: number): number {
	for (let i = from; i < text.length; i++) {
		const ch = text[i];
		if (ch === ">") return i;
		if (ch === "<" || ch === "\n") return -1;
	}
	return -1;
}

function matchReferenceDefinition(
	text: string,
	start: number,
): ExtractedLink | null {
	let closeBracket = start + 1;
	while (
		closeBracket < text.length &&
		text[closeBracket] !== "]" &&
		text[closeBracket] !== "\n"
	)
		closeBracket++;
	if (text[closeBracket] !== "]" || text[closeBracket + 1] !== ":") return null;
	const label = text.slice(start + 1, closeBracket);
	if (!label) return null;

	let i = closeBracket + 2;
	while (i < text.length && (text[i] === " " || text[i] === "\t")) i++;
	if (i >= text.length || text[i] === "\n") return null;

	let rawUrl = "";
	let end = i;
	if (text[i] === "<") {
		const closeAngle = findClosingAngle(text, i + 1);
		if (closeAngle === -1) return null;
		rawUrl = text.slice(i + 1, closeAngle).trim();
		end = closeAngle + 1;
	} else {
		let j = i;
		while (j < text.length && !isWhitespace(text[j])) j++;
		rawUrl = text.slice(i, j);
		end = j;
	}

	const valid = validHttpUrl(rawUrl);
	if (!valid) return null;

	return {
		url: valid,
		label,
		kind: "reference",
		start,
		end,
	};
}

function matchMarkdownLink(
	text: string,
	start: number,
	index: TextIndex,
): { url: string | null; link: ExtractedLink; nextIndex: number } | null {
	const labelEnd = index.labelEnd[start + 1];
	if (labelEnd === -1 || text[labelEnd + 1] !== "(") return null;

	let target = index.targets.get(labelEnd);
	if (target === undefined) {
		target = matchLinkTarget(text, labelEnd + 2, index);
		index.targets.set(labelEnd, target);
	}
	if (!target) return null;

	const valid = validHttpUrl(target.rawUrl);
	return {
		url: valid,
		link: {
			url: valid ?? "",
			label: text.slice(start + 1, labelEnd),
			kind: "markdown",
			start,
			end: target.end,
		},
		nextIndex: target.end,
	};
}

/** Match `destination "title")` from the offset after the opening parenthesis. */
function matchLinkTarget(
	text: string,
	from: number,
	index: TextIndex,
): LinkTarget | null {
	const start = skipBlanks(text, from);
	if (start >= text.length) return null;

	let rawUrl: string;
	let end: number;
	if (text[start] === "<") {
		const closeAngle = findClosingAngle(text, start + 1);
		if (closeAngle === -1) return null;
		rawUrl = text.slice(start + 1, closeAngle).trim();
		end = closeAngle + 1;
	} else {
		end = index.destinationEnd[start];
		rawUrl = text.slice(start, end);
	}

	let closing = index.closings.get(end);
	if (closing === undefined) {
		closing = findLinkClosing(text, end);
		index.closings.set(end, closing);
	}
	return closing === -1 ? null : { rawUrl, end: closing + 1 };
}

/** Skip an optional title and return the offset of the closing `)`, or -1. */
function findLinkClosing(text: string, from: number): number {
	const len = text.length;
	let j = skipBlanks(text, from);
	if (text[j] === '"' || text[j] === "'") {
		const quote = text[j++];
		while (j < len && text[j] !== quote) {
			if (text[j] === "\\" && j + 1 < len) j++;
			j++;
		}
		if (j >= len) return -1;
		j = skipBlanks(text, j + 1);
	}
	return text[j] === ")" ? j : -1;
}

function skipBlanks(text: string, from: number): number {
	let i = from;
	while (text[i] === " " || text[i] === "\t") i++;
	return i;
}

function matchAutolink(text: string, start: number): ExtractedLink | null {
	const close = findClosingAngle(text, start + 1);
	if (close === -1) return null;
	const inner = text.slice(start + 1, close);
	if (/\s/.test(inner)) return null;
	const valid = validHttpUrl(inner);
	if (!valid) return null;
	return {
		url: valid,
		label: null,
		kind: "autolink",
		start,
		end: close + 1,
	};
}

/** Characters trimmed from the end of a bare URL. `)` only when unbalanced. */
const TRAILING_PUNCTUATION = new Set(".,;:!?'\"]})");

function matchBareUrl(text: string, start: number): ExtractedLink | null {
	if (hasInvalidAuthority(text, start)) return null;

	let end = start;
	let unmatchedCloses = 0;
	while (end < text.length && !endsBareUrl(text[end])) {
		if (text[end] === "(") unmatchedCloses--;
		else if (text[end] === ")") unmatchedCloses++;
		end++;
	}

	// Trim trailing punctuation while keeping balanced parentheses inside URLs.
	while (end > start && TRAILING_PUNCTUATION.has(text[end - 1])) {
		if (text[end - 1] === ")") {
			if (unmatchedCloses <= 0) break;
			unmatchedCloses--;
		}
		end--;
	}
	const raw = text.slice(start, end);

	const valid = validHttpUrl(raw);
	if (!valid) return null;

	return {
		url: valid,
		label: null,
		kind: "bare",
		start,
		end: start + raw.length,
	};
}

/**
 * Reject a bare URL by its host and port alone, without reading the rest. In
 * `http://:http://:…` every start would otherwise scan to the end of the run.
 */
function hasInvalidAuthority(text: string, start: number): boolean {
	let end = text.indexOf("//", start);
	while (text[end] === "/" || text[end] === "\\") end++;
	while (
		end < text.length &&
		!endsBareUrl(text[end]) &&
		!"/\\?#".includes(text[end])
	)
		end++;

	// If only punctuation follows, trimming may still shorten the host.
	let next = end;
	while (next < text.length && TRAILING_PUNCTUATION.has(text[next])) next++;
	if (next >= text.length || endsBareUrl(text[next])) return false;

	return validHttpUrl(`${text.slice(start, end)}/`) === null;
}

function endsBareUrl(ch: string): boolean {
	return isWhitespace(ch) || ch === "<" || ch === ">";
}

function isSettledInStream(accumulated: string, link: ExtractedLink): boolean {
	// Markdown inline links & autolinks end on an explicit closing delimiter.
	if (link.kind === "markdown" || link.kind === "autolink") return true;
	// Bare & reference URLs may still be receiving more path characters if they
	// reach the exact end of the currently buffered stream text.
	return link.end < accumulated.length;
}

function validHttpUrl(raw: string): string | null {
	if (!raw) return null;
	try {
		const parsed = new URL(raw);
		if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
			return null;
		return raw;
	} catch {
		return null;
	}
}

// ── General helpers ──

function normalizeForProvenance(raw: string): string | null {
	const parsed = safeParseUrl(raw);
	if (!parsed) return null;
	if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
	parsed.hash = "";
	if (
		(parsed.protocol === "http:" && parsed.port === "80") ||
		(parsed.protocol === "https:" && parsed.port === "443")
	) {
		parsed.port = "";
	}
	if (parsed.pathname.length > 1 && parsed.pathname.endsWith("/")) {
		parsed.pathname = parsed.pathname.slice(0, -1);
	}
	return parsed.href;
}

function matchesAllowedHost(
	hostname: string,
	allowedHosts: readonly string[],
): boolean {
	const normalized = hostname.toLowerCase();
	for (const rule of allowedHosts) {
		if (rule.startsWith(".")) {
			const suffix = rule.slice(1);
			if (normalized === suffix || normalized.endsWith(rule)) return true;
		} else if (normalized === rule) {
			return true;
		}
	}
	return false;
}

function buildCheckLinksResult(links: LinkCheckResult[]): CheckLinksResult {
	const summary: Record<LinkCheckStatus, number> = {
		cited: 0,
		reachable: 0,
		"soft-404": 0,
		dead: 0,
		unverifiable: 0,
		blocked: 0,
		"not-in-sources": 0,
	};
	for (const link of links) summary[link.status]++;
	return { links, summary };
}

function isDnsNotFoundError(err: unknown): boolean {
	let current: unknown = err;
	for (
		let depth = 0;
		depth < 6 && current && typeof current === "object";
		depth++
	) {
		const rec = current as {
			code?: unknown;
			message?: unknown;
			cause?: unknown;
		};
		if (typeof rec.code === "string" && DNS_NOT_FOUND_CODES.has(rec.code)) {
			return true;
		}
		if (
			typeof rec.message === "string" &&
			/\b(?:ENOTFOUND|EAI_NONAME|NXDOMAIN|ERR_NAME_NOT_RESOLVED)\b/.test(
				rec.message,
			)
		) {
			return true;
		}
		current = rec.cause;
	}
	return false;
}

function hasNonRootPath(pathname: string): boolean {
	return pathname !== "" && pathname !== "/";
}

function stripWww(hostname: string): string {
	return hostname.toLowerCase().replace(/^www\./, "");
}

function isPunycodeHost(hostname: string): boolean {
	return hostname
		.toLowerCase()
		.split(".")
		.some((label) => label.startsWith("xn--"));
}

function safeParseUrl(value: string): URL | null {
	try {
		return new URL(value);
	} catch {
		return null;
	}
}

function safeHostname(value: string): string {
	return safeParseUrl(value)?.hostname ?? "";
}

function safeOrigin(value: string): string {
	return safeParseUrl(value)?.origin ?? "";
}

function startsWithAscii(text: string, index: number, prefix: string): boolean {
	if (index + prefix.length > text.length) return false;
	for (let i = 0; i < prefix.length; i++) {
		if (text[index + i].toLowerCase() !== prefix[i]) return false;
	}
	return true;
}

function isWhitespace(ch: string): boolean {
	return ch === " " || ch === "\t" || ch === "\n" || ch === "\r";
}

function addSignal(signals: LinkSignal[], signal: LinkSignal): void {
	if (!signals.includes(signal)) signals.push(signal);
}

function toAsyncIterable(
	input: AsyncIterable<string> | ReadableStream<string>,
): AsyncIterable<string> {
	if (Symbol.asyncIterator in input) {
		return input as AsyncIterable<string>;
	}
	const reader = (input as ReadableStream<string>).getReader();
	return {
		async *[Symbol.asyncIterator]() {
			try {
				while (true) {
					const { done, value } = await reader.read();
					if (done) break;
					yield value;
				}
			} finally {
				reader.releaseLock();
			}
		},
	};
}
