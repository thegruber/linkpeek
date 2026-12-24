import { isPrivateHost } from "./validate.js";

/** The registered domain behind a link and when it was registered. */
export interface RegisteredDomain {
	/** Domain the registry has on record, for example `example.co.uk`. */
	name: string;
	/** Registration date as an ISO 8601 string. */
	registeredAt: string;
}

/** `url` is null when the archive has no working copy. */
export interface ArchiveAnswer {
	url: string | null;
}

/** Asks third-party services about a link. Every method answers null when it can't tell. */
export interface LinkLookups {
	archive(url: string): Promise<ArchiveAnswer | null>;
	domain(hostname: string): Promise<RegisteredDomain | null>;
}

type Fetch = typeof globalThis.fetch;

const ARCHIVE_INDEX_URL = "https://web.archive.org/cdx/search/cdx";
// IANA's list of the registry servers for each top-level domain.
const REGISTRY_LIST_URL = "https://data.iana.org/rdap/dns.json";
const REGISTRY_LIST_TTL_MS = 24 * 60 * 60 * 1000;
// The archive often needs several seconds for a page it has not served lately.
const LOOKUP_TIMEOUT_MS = 10_000;
// Longest domain tried, in labels. `a.b.co.uk` is found through `b.co.uk`.
const MAX_DOMAIN_LABELS = 4;
// Registries answer 400 or 422 instead of 404 for a name below a registered domain.
const NOT_REGISTERED_STATUSES = new Set([400, 404, 422]);
const HEADERS = {
	Accept: "application/rdap+json, application/json",
	"User-Agent": "linkpeek (+https://linkpeek.js.org)",
};

type RegistryList = Map<string, string>;

const registryLists = new WeakMap<
	Fetch,
	{ loadedAt: number; list: Promise<RegistryList> }
>();

export function createLinkLookups(
	fetchImpl: Fetch = globalThis.fetch,
	signal?: AbortSignal,
): LinkLookups {
	const domains = new Map<string, Promise<RegisteredDomain | null>>();
	let archiveRefused = false;

	return {
		async archive(url) {
			if (archiveRefused || !isPublicName(new URL(url).hostname)) return null;
			try {
				const response = await request(
					fetchImpl,
					archiveQuery(url).href,
					signal,
				);
				// The archive blocks clients that keep asking after a 429.
				if (response.status === 429) archiveRefused = true;
				if (!response.ok) return await discard(response);
				return readArchiveAnswer(await response.json(), url);
			} catch {
				return null;
			}
		},

		domain(hostname) {
			const host = hostname.toLowerCase().replace(/\.$/, "");
			let answer = domains.get(host);
			if (!answer) {
				answer = findRegisteredDomain(fetchImpl, host, signal).catch(
					() => null,
				);
				domains.set(host, answer);
			}
			return answer;
		},
	};
}

/** Newest copy that was served with status 200: a saved 404 page proves nothing. */
function archiveQuery(url: string): URL {
	const query = new URL(ARCHIVE_INDEX_URL);
	query.search = new URLSearchParams({
		url,
		// Otherwise a trailing `*` would search for a prefix.
		matchType: "exact",
		filter: "statuscode:200",
		fl: "timestamp",
		limit: "-1",
		output: "json",
	}).toString();
	return query;
}

/** The index answers `[]`, or a header row followed by one row per copy. */
function readArchiveAnswer(body: unknown, url: string): ArchiveAnswer | null {
	if (!Array.isArray(body)) return null;
	if (body.length < 2) return { url: null };
	const timestamp: unknown = body[1]?.[0];
	if (typeof timestamp !== "string" || !/^\d{14}$/.test(timestamp)) return null;
	return { url: `https://web.archive.org/web/${timestamp}/${url}` };
}

/**
 * Ask the registry for the longest name first. The other way round, `co.uk`
 * (itself on record since 2017) would make every new `.co.uk` domain look old.
 */
async function findRegisteredDomain(
	fetchImpl: Fetch,
	host: string,
	signal?: AbortSignal,
): Promise<RegisteredDomain | null> {
	if (!isPublicName(host)) return null;
	const labels = host.replace(/^www\./, "").split(".");
	const registries = await loadRegistries(fetchImpl);
	const registry = registries.get(labels[labels.length - 1]);
	if (!registry) return null;

	for (
		let count = Math.min(labels.length, MAX_DOMAIN_LABELS);
		count >= 2;
		count--
	) {
		const name = labels.slice(-count).join(".");
		const response = await request(
			fetchImpl,
			new URL(`domain/${encodeURIComponent(name)}`, registry).href,
			signal,
		);
		if (response.ok) {
			const registeredAt = readRegistrationDate(await response.json());
			return registeredAt ? { name, registeredAt } : null;
		}
		await discard(response);
		// After any other error, a shorter name could belong to someone else.
		if (!NOT_REGISTERED_STATUSES.has(response.status)) return null;
	}
	return null;
}

function loadRegistries(fetchImpl: Fetch): Promise<RegistryList> {
	const cached = registryLists.get(fetchImpl);
	if (cached && Date.now() - cached.loadedAt < REGISTRY_LIST_TTL_MS) {
		return cached.list;
	}
	// Shared between calls, so one caller's abort signal must not cancel it.
	const list = request(fetchImpl, REGISTRY_LIST_URL).then(async (response) => {
		if (!response.ok) throw new Error(`Registry list: ${response.status}`);
		return readRegistryList(await response.json());
	});
	registryLists.set(fetchImpl, { loadedAt: Date.now(), list });
	list.catch(() => registryLists.delete(fetchImpl));
	return list;
}

function readRegistryList(body: unknown): RegistryList {
	const list: RegistryList = new Map();
	const { services } = body as { services: [string[], string[]][] };
	for (const [suffixes, urls] of services) {
		const url = urls.find((entry) => entry.startsWith("https://"));
		if (!url) continue;
		for (const suffix of suffixes) {
			list.set(suffix.toLowerCase(), url.endsWith("/") ? url : `${url}/`);
		}
	}
	return list;
}

function readRegistrationDate(body: unknown): string | null {
	const { events } = body as {
		events?: { eventAction?: string; eventDate?: string }[];
	};
	let newest = Number.NEGATIVE_INFINITY;
	for (const { eventAction, eventDate } of events ?? []) {
		if (eventAction !== "registration" && eventAction !== "reregistration")
			continue;
		const time = Date.parse(eventDate ?? "");
		if (time > newest) newest = time;
	}
	return Number.isFinite(newest) ? new Date(newest).toISOString() : null;
}

/** Internal hosts and IP addresses are never sent to a third party. */
function isPublicName(host: string): boolean {
	return (
		host.includes(".") &&
		!/^[\d.]+$/.test(host) &&
		!host.startsWith("[") &&
		!isPrivateHost(host)
	);
}

function request(
	fetchImpl: Fetch,
	url: string,
	signal?: AbortSignal,
): Promise<Response> {
	const timeout = AbortSignal.timeout(LOOKUP_TIMEOUT_MS);
	return fetchImpl(url, {
		headers: HEADERS,
		signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
	});
}

async function discard(response: Response): Promise<null> {
	await response.body?.cancel();
	return null;
}
