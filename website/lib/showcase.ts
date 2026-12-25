import { preview, validateUrl } from "linkpeek";

// Real previews for the homepage demo and diagram, fetched by the published package when
// the site is built. Sites that time out or lack a title and image are left
// out, so a flaky network shortens the list instead of breaking the build.
const SITES = [
	"https://github.com",
	"https://nodejs.org/en",
	"https://developer.mozilla.org/en-US/",
	"https://www.typescriptlang.org",
	"https://vercel.com",
	"https://bun.sh",
	"https://deno.com",
	"https://nextjs.org",
	"https://www.cloudflare.com",
	"https://astro.build",
	"https://vitejs.dev",
	"https://react.dev",
];

export interface ShowcaseCard {
	url: string;
	host: string;
	title: string;
	description: string | null;
	image: string;
	imageAlt: string | null;
	twitterCard: string | null;
	favicon: string | null;
	/** Bytes up to and including </head>, and of the whole HTML document. */
	headBytes: number;
	pageBytes: number;
	/**
	 * What linkpeek read: the head, or the default limit when the head is
	 * longer than that (then `truncated` is true).
	 */
	readBytes: number;
	truncated: boolean;
}

/** The normal read limit, set as a hard one so `readBytes` is exact. */
const LIMIT = 30_000;

let cached: Promise<ShowcaseCard[]> | undefined;

/** When the previews were captured: the time this site was built. */
export const capturedAt = new Date();
export const capturedLabel = new Intl.DateTimeFormat("en", {
	day: "numeric",
	month: "short",
	year: "numeric",
	timeZone: "UTC",
}).format(capturedAt);

export function showcase(): Promise<ShowcaseCard[]> {
	cached ??= Promise.all(
		SITES.map(async (url): Promise<ShowcaseCard | null> => {
			try {
				const result = await preview(url, {
					timeout: 6000,
					maxBytes: LIMIT,
				});
				if (!result.title || !result.image || result.statusCode >= 400) {
					return null;
				}
				const [sizes, embeddable] = await Promise.all([
					measure(result.canonicalUrl),
					canEmbed(result.image),
				]);
				if (!sizes || !embeddable) return null;
				return {
					url: result.canonicalUrl,
					host: new URL(result.canonicalUrl).host.replace(/^www\./, ""),
					title: result.title,
					description: result.description,
					image: result.image,
					imageAlt: result.imageAlt,
					twitterCard: result.twitterCard,
					favicon: result.favicon,
					...sizes,
					readBytes: Math.min(sizes.headBytes, LIMIT),
					truncated: result.truncated || sizes.headBytes > LIMIT,
				};
			} catch {
				return null;
			}
		}),
	).then((cards) => cards.filter((card) => card !== null));
	return cached;
}

// Downloads the full document once to show how much of it is <head>: the
// part linkpeek reads before it cancels the stream.
async function measure(
	url: string,
): Promise<{ headBytes: number; pageBytes: number } | null> {
	validateUrl(url);
	const response = await fetch(url, {
		signal: AbortSignal.timeout(8000),
		headers: { "user-agent": "Twitterbot/1.0" },
	});
	if (!response.ok) return null;
	const bytes = new Uint8Array(await response.arrayBuffer());
	const text = new TextDecoder().decode(bytes);
	const end = text.search(/<\/head\s*>/i);
	if (end < 0) return null;
	const headBytes = new TextEncoder().encode(text.slice(0, end + 7)).length;
	return { headBytes, pageBytes: bytes.length };
}

// Some sites forbid cross-origin use of their images (Cross-Origin-Resource-
// Policy); those cards would render a broken image, so they are skipped.
async function canEmbed(image: string): Promise<boolean> {
	try {
		// Image URLs come from third-party pages: never fetch a private address.
		validateUrl(image);
		const response = await fetch(image, {
			method: "GET",
			signal: AbortSignal.timeout(6000),
		});
		await response.body?.cancel();
		const policy = response.headers.get("cross-origin-resource-policy");
		return (
			response.ok &&
			(response.headers.get("content-type") ?? "").startsWith("image/") &&
			(!policy || policy === "cross-origin")
		);
	} catch {
		return false;
	}
}
