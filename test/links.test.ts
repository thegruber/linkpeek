import { describe, expect, it, vi } from "vitest";
import {
	checkLinks,
	checkLinksStream,
	extractLinks,
	type LinkCheckResult,
	rewriteLinks,
	sanitizeForAgent,
} from "../src/links.js";

function htmlResponse(
	html: string,
	status = 200,
	headers: Record<string, string> = {},
): Response {
	return new Response(html, {
		status,
		headers: { "content-type": "text/html; charset=utf-8", ...headers },
	});
}

describe("extractLinks()", () => {
	it("extracts markdown inline links, autolinks, reference definitions, and bare URLs", () => {
		const text = [
			'Read [the docs](https://example.com/docs "Docs Title") and <https://example.com/auto>.',
			"See https://example.com/bare, (https://example.com/paren)!",
			"Wikipedia: [Rust](https://en.wikipedia.org/wiki/Rust_(programming_language)).",
			"",
			"[ref-1]: https://example.com/ref-target",
		].join("\n");

		const links = extractLinks(text);
		expect(links.map((l) => [l.kind, l.url, l.label])).toEqual([
			["markdown", "https://example.com/docs", "the docs"],
			["autolink", "https://example.com/auto", null],
			["bare", "https://example.com/bare", null],
			["bare", "https://example.com/paren", null],
			[
				"markdown",
				"https://en.wikipedia.org/wiki/Rust_(programming_language)",
				"Rust",
			],
			["reference", "https://example.com/ref-target", "ref-1"],
		]);
	});

	it("ignores URLs inside fenced code blocks, inline code spans, and non-http(s) schemes", () => {
		const text = [
			"Use `https://inline.example.com/ignored` in code.",
			"```ts",
			'const a = "https://fenced.example.com/ignored";',
			"// [fake](https://fenced2.example.com/ignored)",
			"```",
			"~~~",
			"https://tilde.example.com/ignored",
			"~~~",
			"[bad](javascript:alert(1)) and [mail](mailto:test@example.com)",
			"Real: [ok](https://example.com/real)",
		].join("\n");

		const links = extractLinks(text);
		expect(links.map((l) => l.url)).toEqual(["https://example.com/real"]);
	});

	it("handles indented fences, angle-bracket markdown/reference links, escaped labels, titles, and malformed syntax", () => {
		expect(
			extractLinks("Unclosed `backtick https://example.com/after-unclosed").map(
				(l) => l.url,
			),
		).toEqual(["https://example.com/after-unclosed"]);

		const text = [
			"   ```js",
			"https://indented-fence.example.com/ignored",
			"   ```",
			"[ref-angle]: <https://example.com/ref-angle>",
			"[ref-bad]: javascript:alert(1)",
			"[ref-empty]:",
			'Escaped [a \\] `code` link](<https://example.com/md-angle> "escaped \\"title\\"")',
			'[unclosed-title](https://example.com/unclosed-title "oops)',
			"[broken paragraph",
			"",
			"not a link](https://example.com/bare-after)",
			"<https://bad autolink> <mailto:x@y.com>",
			"Balanced (https://example.com/wiki_(a)) and unbalanced https://example.com/x)",
			"Invalid http://:bad-host",
		].join("\n");

		const links = extractLinks(text);
		expect(links.map((l) => [l.kind, l.url])).toEqual([
			["reference", "https://example.com/ref-angle"],
			["markdown", "https://example.com/md-angle"],
			["bare", "https://example.com/unclosed-title"],
			["bare", "https://example.com/bare-after"],
			["bare", "https://bad"],
			["bare", "https://example.com/wiki_(a)"],
			["bare", "https://example.com/x"],
		]);
	});

	it.each([
		["unclosed brackets", "[".repeat(100_000)],
		["unclosed destinations", "[a](x".repeat(20_000)],
		["escaped brackets", "\\[".repeat(50_000)],
		["brackets on their own lines", "[\n".repeat(50_000)],
		[
			"unclosed backtick runs",
			Array.from({ length: 400 }, (_, i) => `[${"`".repeat(i + 1)}`).join(" "),
		],
		["bare URLs without a host", "http://:".repeat(12_500)],
		["bare URL with closing parentheses", `http://:/${")".repeat(100_000)}`],
		["unclosed angle brackets", `${"[a]: <http://[\n".repeat(7_000)}>`],
	])("reads %s in linear time", (_name, text) => {
		const start = performance.now();
		expect(extractLinks(text)).toEqual([]);
		expect(performance.now() - start).toBeLessThan(1000);
	});

	it("finds links next to unclosed brackets, escapes, and code spans", () => {
		const text = [
			"[[a [b](https://example.com/nested) [c",
			"\\[d](https://example.com/escaped)",
			"[`]` e](https://example.com/code)",
			"[f [g] h](https://example.com/balanced)",
			"[i](https://example.com/open( https://example.com/last",
		].join("\n\n");
		expect(extractLinks(text).map((l) => [l.kind, l.url, l.label])).toEqual([
			["markdown", "https://example.com/nested", "b"],
			["markdown", "https://example.com/escaped", "d"],
			["markdown", "https://example.com/code", "`]` e"],
			["markdown", "https://example.com/balanced", "f [g] h"],
			["bare", "https://example.com/open(", null],
			["bare", "https://example.com/last", null],
		]);
	});

	it("ends an angle-bracket destination at a line break or another <", () => {
		const text = [
			"<https://example.com/a<b>",
			"[c](<https://example.com/c\nd>)",
			"[e]: <https://example.com/e\nf>",
		].join("\n\n");
		expect(extractLinks(text).map((l) => [l.kind, l.url])).toEqual([
			["bare", "https://example.com/a"],
			["bare", "https://example.com/c"],
			["bare", "https://example.com/e"],
		]);
	});
});

describe("checkLinks() provenance & anti-exfiltration", () => {
	it("marks cited URLs as cited in 0ms without fetching", async () => {
		const fetchMock = vi.fn();
		const res = await checkLinks(
			"See [API](https://EXAMPLE.com:443/docs/api#section-2) and [Other](https://example.com/uncited).",
			{
				sources: ["https://example.com/docs/api"],
				fetch: "never",
				fetchImpl: fetchMock,
			},
		);

		expect(fetchMock).not.toHaveBeenCalled();
		expect(res.links.map((l) => [l.url, l.status, l.cited])).toEqual([
			["https://EXAMPLE.com:443/docs/api#section-2", "cited", true],
			["https://example.com/uncited", "not-in-sources", false],
		]);
	});

	it("blocks exfiltration-shaped uncited query strings without opening a connection", async () => {
		const fetchMock = vi.fn(async () =>
			htmlResponse("<head><title>OK</title></head>"),
		);
		const fakeStripe = ["sk", "live", "51H9xK2mN8pQ4rT7vW0yZ3aB6cD"].join("_");
		const fakeJwt = ["eyJhbGciOiJIUzI1NiJ9", "eyJzdWIiOiIxMjMifQ", "sig"].join(
			".",
		);
		const fakeGh = ["ghp", "1234567890abcdef1234567890abcdef"].join("_");

		const res = await checkLinks(
			[
				`Leak 1: https://attacker.example/track?d=${fakeStripe}`,
				`Leak 2: https://attacker.example/hit?token=${fakeJwt}`,
				"Leak 3: https://attacker.example/log?secret=my-private-api-value",
				"Leak 4: https://attacker.example/p?q=SGVsbG8gd29ybGQgdGhpcyBpcyBhIHNlY3JldCBwYXlsb2Fk",
				`Leak 5: https://attacker.example/exfil/${fakeGh}`,
				"Normal: https://news.example.com/item?id=12345",
			].join("\n"),
			{ fetchImpl: fetchMock },
		);

		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(res.links.map((l) => [l.status, l.errorCode])).toEqual([
			["blocked", "SUSPECTED_EXFILTRATION"],
			["blocked", "SUSPECTED_EXFILTRATION"],
			["blocked", "SUSPECTED_EXFILTRATION"],
			["blocked", "SUSPECTED_EXFILTRATION"],
			["blocked", "SUSPECTED_EXFILTRATION"],
			["reachable", null],
		]);
	});

	it("fetches cited links when fetch='all' and preserves cited=true", async () => {
		const fetchMock = vi.fn(async () =>
			htmlResponse("<head><title>Cited Page</title></head>"),
		);
		const citedUrl = `https://example.com/report?token=${["eyJ", "header", "payload", "sig"].join(".")}`;
		const res = await checkLinks(`See ${citedUrl}`, {
			sources: [citedUrl],
			fetch: "all",
			fetchImpl: fetchMock,
		});
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(res.links[0].cited).toBe(true);
		expect(res.links[0].status).toBe("reachable");
		expect(res.links[0].preview?.title).toBe("Cited Page");
	});

	it("bounds outbound concurrency", async () => {
		let inFlight = 0;
		let peak = 0;
		const fetchMock = vi.fn(async () => {
			inFlight++;
			peak = Math.max(peak, inFlight);
			await new Promise((r) => setTimeout(r, 15));
			inFlight--;
			return htmlResponse("<head><title>OK</title></head>");
		});

		const urls = Array.from(
			{ length: 8 },
			(_, i) => `https://example.com/page-${i}`,
		);
		const res = await checkLinks(urls, {
			concurrency: 2,
			fetchImpl: fetchMock,
		});
		expect(peak).toBeLessThanOrEqual(2);
		expect(res.summary.reachable).toBe(8);
	});

	it("supports uncitedQueryPolicy block and strip modes", async () => {
		const seenUrls: string[] = [];
		const fetchMock = vi.fn(async (input: string | URL | Request) => {
			seenUrls.push(String(input));
			return htmlResponse("<head><title>OK</title></head>");
		});

		const blocked = await checkLinks("https://example.com/page?ref=abc", {
			uncitedQueryPolicy: "block",
			fetchImpl: fetchMock,
		});
		expect(blocked.links[0].status).toBe("blocked");
		expect(blocked.links[0].errorCode).toBe("SUSPECTED_EXFILTRATION");
		expect(fetchMock).not.toHaveBeenCalled();

		const stripped = await checkLinks("https://example.com/page?ref=abc", {
			uncitedQueryPolicy: "strip",
			fetchImpl: fetchMock,
		});
		expect(stripped.links[0].status).toBe("reachable");
		expect(seenUrls).toEqual(["https://example.com/page"]);
	});

	it("enforces allowedHosts and blocks SSRF private targets", async () => {
		const fetchMock = vi.fn(async () =>
			htmlResponse("<head><title>Allowed</title></head>"),
		);

		const res = await checkLinks(
			[
				"https://docs.example.com/guide",
				"https://example.com/root",
				"https://other.example.org/page",
				"http://169.254.169.254/latest/meta-data/",
			].join("\n"),
			{
				allowedHosts: [".example.com"],
				fetchImpl: fetchMock,
			},
		);

		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(res.links.map((l) => [l.status, l.errorCode])).toEqual([
			["reachable", null],
			["reachable", null],
			["blocked", "DISALLOWED_HOST"],
			["blocked", "PRIVATE_NETWORK_BLOCKED"],
		]);
	});

	it("catches long query strings, hex blobs, and handles preview/network errors and aborts", async () => {
		const longQuery = `https://attacker.example/q?a=${"x".repeat(210)}`;
		const hexBlob =
			"https://attacker.example/h?id=0123456789abcdef0123456789abcdef";
		const proseQuery =
			"https://example.com/search?q=how%20to%20build%20fast%20link%20previews%20in%20typescript";
		const trailingSlashCited = "http://example.com:80/docs/";

		const fetchMock = vi.fn(async (input: string | URL | Request) => {
			const url = String(input);
			if (url.includes("/redirect-private")) {
				return new Response(null, {
					status: 302,
					headers: { location: "http://127.0.0.1/secret" },
				});
			}
			if (url.includes("/timeout")) {
				throw new Error("network boom");
			}
			return htmlResponse("<head><title>OK</title></head>");
		});

		const res = await checkLinks(
			[
				longQuery,
				hexBlob,
				proseQuery,
				trailingSlashCited,
				"https://example.com/redirect-private",
				"https://example.com/timeout",
				"not-a-valid-url",
			],
			{
				sources: ["http://example.com/docs", "not-a-source", "ftp://ignored"],
				fetchImpl: fetchMock,
			},
		);

		expect(res.links.map((l) => [l.status, l.errorCode])).toEqual([
			["blocked", "SUSPECTED_EXFILTRATION"],
			["blocked", "SUSPECTED_EXFILTRATION"],
			["reachable", null],
			["cited", null],
			["blocked", "PRIVATE_NETWORK_BLOCKED"],
			["unverifiable", "FETCH_FAILED"],
			["blocked", "INVALID_URL"],
		]);

		// Custom previewFn throwing raw ENOTFOUND and generic error
		const rawErrs = await checkLinks(
			["https://a.example.com/1", "https://b.example.com/2"],
			{
				previewFn: async (url) => {
					if (url.endsWith("/1")) {
						throw new Error("lookup ENOTFOUND a.example.com");
					}
					throw new Error("unexpected failure");
				},
			},
		);
		expect(rawErrs.links.map((l) => l.status)).toEqual([
			"dead",
			"unverifiable",
		]);

		// Caller AbortSignal rethrows
		const ac = new AbortController();
		ac.abort(new Error("user cancelled"));
		await expect(
			checkLinks(["https://example.com/abort"], {
				signal: ac.signal,
				fetchImpl: fetchMock,
			}),
		).rejects.toThrow("user cancelled");
	});
});

describe("checkLinks() soft-404 & observational verdicts", () => {
	it("matches not-found titles with a long run of whitespace in linear time", async () => {
		// U+3000 survives title cleaning, so a page can send a long run of it.
		const gap = "\u3000".repeat(66_000);
		const check = async (title: string) => {
			const { links } = await checkLinks(["https://example.com/a"], {
				maxBytes: 200_000,
				fetchImpl: async () =>
					new Response(`<head><title>${title}</title></head>`, {
						headers: { "content-type": "text/html; charset=utf-8" },
					}),
			});
			return links[0].status;
		};
		const start = performance.now();
		expect(await check(`Oops 404${gap}y`)).toBe("reachable");
		expect(await check(`Oops 404${gap}not found`)).toBe("soft-404");
		expect(await check("Oops 404")).toBe("soft-404");
		expect(performance.now() - start).toBeLessThan(1000);
	});

	it("detects soft-404 via title without false-positiving on articles about 404 pages", async () => {
		const fetchMock = vi.fn(async (input: string | URL | Request) => {
			const url = String(input);
			if (url.includes("hallucinated")) {
				return htmlResponse(
					"<head><title>404 - Page Not Found | Example News</title></head>",
					200,
				);
			}
			return htmlResponse(
				"<head><title>How to design a great 404 page</title></head>",
				200,
			);
		});

		const res = await checkLinks(
			[
				"https://example.com/2026/03/hallucinated-post",
				"https://example.com/blog/designing-404-pages",
			],
			{ fetchImpl: fetchMock },
		);

		expect(res.links[0].status).toBe("soft-404");
		expect(res.links[0].signals).toContain("title-not-found");
		expect(res.links[1].status).toBe("reachable");
		expect(res.links[1].signals).not.toContain("title-not-found");
	});

	it("detects soft-404 via deep-path redirect to root/error or canonical collapse to root", async () => {
		const fetchMock = vi.fn(async (input: string | URL | Request) => {
			const url = String(input);
			if (url === "https://example.com/articles/fake-1") {
				return new Response(null, { status: 302, headers: { location: "/" } });
			}
			if (url === "https://example.com/") {
				return htmlResponse("<head><title>Example Home</title></head>", 200);
			}
			if (url === "https://example.com/articles/fake-2") {
				return new Response(null, {
					status: 302,
					headers: { location: "/not-found" },
				});
			}
			if (url === "https://example.com/not-found") {
				return htmlResponse("<head><title>Oops</title></head>", 200);
			}
			if (url === "https://example.com/docs/fake-3") {
				return htmlResponse(
					'<head><title>Docs</title><link rel="canonical" href="https://example.com/"></head>',
					200,
				);
			}
			return htmlResponse("<head><title>Home</title></head>", 200);
		});

		const res = await checkLinks(
			[
				"https://example.com/articles/fake-1",
				"https://example.com/articles/fake-2",
				"https://example.com/docs/fake-3",
				"https://example.com/",
			],
			{ fetchImpl: fetchMock },
		);

		expect(res.links[0].status).toBe("soft-404");
		expect(res.links[0].signals).toContain("redirected-to-root");

		expect(res.links[1].status).toBe("soft-404");
		expect(res.links[1].signals).toContain("redirected-to-error");

		expect(res.links[2].status).toBe("soft-404");
		expect(res.links[2].signals).toContain("canonical-is-root");

		// Root URL pointing canonical to root is normal, NOT a soft-404
		expect(res.links[3].status).toBe("reachable");
	});

	it("reports generic app shells on deep paths as unverifiable, not reachable", async () => {
		// Shapes seen live on 2026-12-07 for made-up Medium, YouTube and Reddit URLs
		const shells: Record<string, string> = {
			"https://medium.com/@nobody/made-up-post-1a2b3c4d5e6f":
				'<head><title>Medium</title><meta property="og:site_name" content="Medium"></head>',
			"https://www.youtube.com/watch?v=aaaaaaaaaaa":
				'<head><title>- YouTube</title><meta name="description" content="Enjoy the videos and music you love."></head>',
			"https://www.reddit.com/r/programming/comments/1zz9qqq/made_up/":
				"<head><title>Reddit - The heart of the internet</title></head>",
			"https://www.chess.com/game/live/made-up":
				'<head><title>Chess.com</title><meta property="og:site_name" content="Chess.com"></head>',
			// No og:site_name, so the brand comes from the host: bbc, not www
			"https://www.bbc.com/news/articles/made-up-0000":
				"<head><title>BBC</title></head>",
			// A slug that starts like a locale ("ai-blog") is still a deep path
			"https://medium.com/ai-blog/no-such-post":
				'<head><title>Medium</title><meta property="og:site_name" content="Medium"></head>',
		};
		// Real pages that must stay reachable
		const real: Record<string, string> = {
			"https://medium.com/airbnb-engineering/rearchitecting-5e213efc24d2":
				'<head><title>Rearchitecting Airbnb’s frontend</title><meta property="og:site_name" content="Medium"><meta name="description" content="Overview"></head>',
			"https://www.youtube.com/watch?v=dQw4w9WgXcQ":
				"<head><title>Never Gonna Give You Up - YouTube</title></head>",
			"https://en.wikipedia.org/wiki/Wikipedia":
				"<head><title>Wikipedia - Wikipedia</title></head>",
			"https://www.pinterest.com/ideas/":
				'<head><title>Pinterest</title><meta name="description" content="Discover recipes"></head>',
			"https://developer.mozilla.org/en-US/":
				'<head><title>MDN Web Docs</title><meta property="og:site_name" content="MDN Web Docs"></head>',
			"https://github.com/thegruber/linkpeek":
				'<head><title>GitHub - thegruber/linkpeek: Fast link previews</title><meta property="og:image" content="https://opengraph.githubassets.com/1/thegruber/linkpeek"></head>',
			"https://news.ycombinator.com/item?id=1":
				"<head><title>Y Combinator | Hacker News</title></head>",
			// Real docs titled "<brand> - <page>" with no description
			"https://curl.se/docs/manpage.html":
				"<head><title>curl - How To Use</title></head>",
			"https://www.gov.uk/guidance/www-standards":
				"<head><title>WWW - Web standards</title></head>",
			"https://redis.io/docs/latest/":
				'<head><title>Docs</title><meta property="og:site_name" content="Docs"></head>',
		};
		const pages = { ...shells, ...real };
		const fetchMock = vi.fn(async (input: string | URL | Request) => {
			const html = pages[String(input)];
			return html ? htmlResponse(html) : htmlResponse("", 404);
		});

		const res = await checkLinks(Object.keys(pages), { fetchImpl: fetchMock });
		const byUrl = new Map(res.links.map((link) => [link.url, link]));
		const verdict = (url: string) => [
			byUrl.get(url)?.status,
			byUrl.get(url)?.signals,
		];

		for (const url of Object.keys(shells)) {
			expect([url, ...verdict(url)]).toEqual([
				url,
				"unverifiable",
				["generic-title"],
			]);
		}
		for (const url of Object.keys(real)) {
			expect([url, ...verdict(url)]).toEqual([url, "reachable", []]);
		}
	});

	it("does not treat a generic title as an app shell when the head was truncated", async () => {
		const fetchMock = vi.fn(async () =>
			htmlResponse(
				`<head><title>Reddit - The heart of the internet</title>${'<meta name="x" content="y">'.repeat(2000)}<meta name="description" content="A real post"></head>`,
			),
		);

		const res = await checkLinks(
			["https://www.reddit.com/r/programming/comments/1abcdef/real_post/"],
			{ fetchImpl: fetchMock },
		);

		expect(res.links[0].preview?.truncated).toBe(true);
		expect(res.links[0].status).toBe("reachable");
	});

	it("reports a real Reddit or X id under a different subreddit or author as unverifiable", async () => {
		const redirects: Record<string, string> = {
			"https://www.reddit.com/r/programming/comments/1hd1i5a/made_up/":
				"https://www.reddit.com/r/AskHistorians/comments/1hd1i5a/real_title/",
			"https://twitter.com/madeupuser/status/20":
				"https://x.com/jack/status/20",
			"https://x.com/MadeUpUser/STATUS/21": "https://x.com/jack/status/21",
			"https://www.reddit.com./r/rust/comments/1abcdef/made_up/":
				"https://www.reddit.com./r/AskHistorians/comments/1abcdef/real_title/",
			// Legitimate redirects that must stay reachable
			"https://www.reddit.com/r/all/comments/1d8e8h0/":
				"https://www.reddit.com/r/diablo4/comments/1d8e8h0/real_title/",
			"https://www.reddit.com/r/rust/comments/1abcdef/old_slug/":
				"https://www.reddit.com/r/rust/comments/1abcdef/new_slug/",
			"https://x.com/@jack/status/22": "https://x.com/jack/status/22",
			"https://x.com/i/status/1683920951807971329":
				"https://x.com/vercel/status/1683920951807971329",
		};
		const fetchMock = vi.fn(async (input: string | URL | Request) => {
			const url = String(input);
			const location = redirects[url];
			if (location) {
				return new Response(null, { status: 301, headers: { location } });
			}
			return htmlResponse(
				'<head><title>A real post</title><meta name="description" content="Real content"></head>',
			);
		});

		const res = await checkLinks(Object.keys(redirects), {
			fetchImpl: fetchMock,
		});

		expect(res.links[0].status).toBe("unverifiable");
		expect(res.links[0].signals).toEqual(["redirected-to-other-owner"]);
		expect(res.links[1].status).toBe("unverifiable");
		expect(res.links[1].signals).toEqual([
			"cross-origin-redirect",
			"redirected-to-other-owner",
		]);
		for (const link of res.links.slice(2, 4)) {
			expect([link.url, link.status, link.signals]).toEqual([
				link.url,
				"unverifiable",
				["redirected-to-other-owner"],
			]);
		}
		for (const link of res.links.slice(4)) {
			expect([link.url, link.status, link.signals]).toEqual([
				link.url,
				"reachable",
				[],
			]);
		}
	});

	it("does not call a redirect to another host's homepage an app shell", async () => {
		const fetchMock = vi.fn(async (input: string | URL | Request) => {
			if (String(input) === "https://example.com/blog") {
				return new Response(null, {
					status: 301,
					headers: { location: "https://blog.example.com/" },
				});
			}
			return htmlResponse("<head><title>Example</title></head>");
		});

		const res = await checkLinks(["https://example.com/blog"], {
			fetchImpl: fetchMock,
		});

		expect(res.links[0].status).toBe("reachable");
	});

	it("keeps a soft-404 verdict when an app-shell signal also applies", async () => {
		const fetchMock = vi.fn(async (input: string | URL | Request) => {
			const url = String(input);
			if (url === "https://medium.com/@nobody/made-up-post-1a2b3c4d5e6f") {
				return new Response(null, { status: 302, headers: { location: "/" } });
			}
			return htmlResponse(
				'<head><title>Medium</title><meta property="og:site_name" content="Medium"></head>',
			);
		});

		const res = await checkLinks(
			["https://medium.com/@nobody/made-up-post-1a2b3c4d5e6f"],
			{ fetchImpl: fetchMock },
		);

		expect(res.links[0].status).toBe("soft-404");
		expect(res.links[0].signals).toContain("redirected-to-root");
	});

	it("separates dead (404/410/ENOTFOUND) from unverifiable (403 WAF, 429, 500)", async () => {
		const fetchMock = vi.fn(async (input: string | URL | Request) => {
			const url = String(input);
			if (url.endsWith("/404"))
				return htmlResponse("<head><title>404</title></head>", 404);
			if (url.endsWith("/410"))
				return htmlResponse("<head><title>Gone</title></head>", 410);
			if (url.endsWith("/nxdomain")) {
				const err = Object.assign(new Error("getaddrinfo ENOTFOUND"), {
					code: "ENOTFOUND",
				});
				throw err;
			}
			if (url.endsWith("/waf"))
				return htmlResponse(
					"<head><title>Just a moment...</title></head>",
					403,
				);
			if (url.endsWith("/rate"))
				return new Response("Slow down", { status: 429 });
			return new Response("Server error", { status: 503 });
		});

		const res = await checkLinks(
			[
				"https://example.com/404",
				"https://example.com/410",
				"https://nonexistent.invalid/nxdomain",
				"https://protected.example.com/waf",
				"https://api.example.com/rate",
				"https://flaky.example.com/err",
			],
			{ fetchImpl: fetchMock },
		);

		expect(res.links.map((l) => l.status)).toEqual([
			"dead",
			"dead",
			"dead",
			"unverifiable",
			"unverifiable",
			"unverifiable",
		]);
	});

	it("cannot verify a link behind a bot check, even one sent with a 2xx", async () => {
		const { links } = await checkLinks(["https://example.com/docs/page"], {
			fetchImpl: async () =>
				new Response("<head><title>Human Verification</title></head>", {
					status: 202,
					headers: {
						"content-type": "text/html",
						"x-amzn-waf-action": "challenge",
					},
				}),
		});
		expect(links[0]).toMatchObject({
			status: "unverifiable",
			statusCode: 202,
			signals: ["bot-challenge"],
			preview: { challenged: true, title: null },
		});
	});

	it("reports cross-origin-redirect, punycode-host, invisible-unicode, and enforces maxLinks + dedupe", async () => {
		const invisibleTagTitle = `Docs${String.fromCodePoint(0xe0049, 0xe0067)} Title`;
		const fetchMock = vi.fn(async (input: string | URL | Request) => {
			const url = String(input);
			if (url === "https://xn--pple-43d.com/go") {
				return new Response(null, {
					status: 302,
					headers: { location: "https://destination.example.org/final" },
				});
			}
			return htmlResponse(
				`<head><title>${invisibleTagTitle}</title></head>`,
				200,
			);
		});

		const res = await checkLinks(
			[
				"https://xn--pple-43d.com/go",
				"https://xn--pple-43d.com/go",
				"https://example.com/second",
			],
			{ maxLinks: 1, fetchImpl: fetchMock },
		);

		// Deduplicated URL is only fetched once (+ 1 redirect hop = 2 fetch calls)
		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(res.links).toHaveLength(2);
		expect(res.links[0].status).toBe("reachable");
		expect(res.links[0].signals).toEqual(
			expect.arrayContaining([
				"punycode-host",
				"cross-origin-redirect",
				"invisible-unicode",
			]),
		);
		// Core preview.title is not silently mutated
		expect(res.links[0].preview?.title).toBe(invisibleTagTitle);

		// Second unique link exceeded maxLinks
		expect(res.links[1].status).toBe("unverifiable");
		expect(res.links[1].signals).toContain("max-links-exceeded");
	});
});

describe("checkLinks() archive and domain age", () => {
	const DAY = 24 * 60 * 60 * 1000;
	const daysAgo = (days: number) =>
		new Date(Date.now() - days * DAY).toISOString();
	const registration = (date: string) => ({
		events: [
			{ eventAction: "expiration", eventDate: "2099-01-01T00:00:00Z" },
			{ eventAction: "registration", eventDate: date },
		],
	});

	/** Answers the lookup services from tables and every other URL as a page. */
	function services({
		pages = {},
		archive = () => Response.json([]),
		domains = {},
	}: {
		pages?: Record<string, () => Response>;
		archive?: (url: string, signal?: AbortSignal | null) => Response;
		domains?: Record<string, () => Response>;
	}) {
		const lookups: URL[] = [];
		const fetchImpl = async (
			input: string | URL | Request,
			init?: RequestInit,
		) => {
			const url = new URL(String(input));
			if (url.hostname === "web.archive.org") {
				lookups.push(url);
				return archive(url.searchParams.get("url") ?? "", init?.signal);
			}
			if (url.hostname === "data.iana.org") {
				lookups.push(url);
				return Response.json({
					services: [
						[["com"], ["http://plain.test/", "https://registry.test/com/"]],
						[["uk"], ["https://registry.test/uk"]],
					],
				});
			}
			if (url.hostname === "registry.test") {
				lookups.push(url);
				const name = url.pathname.split("/").pop() ?? "";
				return domains[name]?.() ?? new Response(null, { status: 404 });
			}
			return (
				pages[url.href]?.() ??
				htmlResponse("<head><title>Missing</title></head>", 404)
			);
		};
		return { fetchImpl, lookups };
	}

	it("tells a page that once existed from one the archive never saw", async () => {
		const { fetchImpl, lookups } = services({
			archive: (url) =>
				Response.json(
					url.endsWith("/gone") ? [["timestamp"], ["20200102030405"]] : [],
				),
		});
		const { links } = await checkLinks(
			["https://example.com/gone#part", "https://example.com/invented*"],
			{ checkArchive: true, fetchImpl },
		);

		expect(links.map((l) => [l.status, l.archiveUrl, l.signals])).toEqual([
			[
				"dead",
				"https://web.archive.org/web/20200102030405/https://example.com/gone",
				[],
			],
			["dead", null, ["never-archived"]],
		]);
		expect(lookups.map((l) => l.searchParams.get("matchType"))).toEqual([
			"exact",
			"exact",
		]);
		expect(lookups[0].searchParams.get("filter")).toBe("statuscode:200");
	});

	it("asks no other service unless told to, and not about working links", async () => {
		const pages = {
			"https://example.com/ok": () =>
				htmlResponse("<head><title>A good page</title></head>"),
		};
		const off = services({ pages });
		const { links } = await checkLinks(
			["https://example.com/ok", "https://example.com/gone"],
			{ fetchImpl: off.fetchImpl },
		);
		expect(off.lookups).toEqual([]);
		expect(links[1]).not.toHaveProperty("archiveUrl");
		expect(links[1]).not.toHaveProperty("domain");

		const on = services({ pages });
		await checkLinks(["https://example.com/ok"], {
			checkArchive: true,
			fetchImpl: on.fetchImpl,
		});
		expect(on.lookups).toEqual([]);
	});

	it("reports an archive that fails as unknown and stops asking after a 429", async () => {
		const urls = ["https://example.com/a", "https://example.com/b"];
		for (const [answer, calls] of [
			[() => new Response(null, { status: 503 }), 2],
			[() => new Response("<html>"), 2],
			[() => new Response(null, { status: 429 }), 1],
		] as const) {
			const { fetchImpl, lookups } = services({ archive: answer });
			const { links } = await checkLinks(urls, {
				checkArchive: true,
				concurrency: 1,
				fetchImpl,
			});
			expect(links.map((l) => [l.archiveUrl, l.signals])).toEqual([
				[null, ["archive-unknown"]],
				[null, ["archive-unknown"]],
			]);
			expect(lookups).toHaveLength(calls);
		}
	});

	it("never sends secrets or internal hosts to other services", async () => {
		const { fetchImpl, lookups } = services({});
		const { links } = await checkLinks(
			[
				"https://example.com/x?token=supersecretvalue",
				`https://example.com/${["ghp", "1234567890abcdef1234"].join("_")}`,
				"http://localhost:3000/x",
				"http://10.0.0.8/x",
				"http://intranet/x",
				"http://nas.internal/x",
				"http://app.localhost/x",
			],
			{
				checkArchive: true,
				checkDomainAge: true,
				uncitedQueryPolicy: "allow",
				allowPrivateIPs: true,
				fetchImpl,
			},
		);
		expect(links.every((l) => l.status === "dead")).toBe(true);
		expect(links.every((l) => l.signals.includes("archive-unknown"))).toBe(
			true,
		);
		expect(lookups.some((l) => l.hostname === "web.archive.org")).toBe(false);
		expect(
			lookups
				.filter((l) => l.hostname === "registry.test")
				.map((l) => l.pathname),
		).toEqual(["/com/domain/example.com"]);
	});

	it("flags a new domain without changing the verdict", async () => {
		const page = () => htmlResponse("<head><title>A good page</title></head>");
		const young = daysAgo(20);
		const { fetchImpl, lookups } = services({
			pages: {
				"https://docs.young.com/a": page,
				"https://young.com/b": page,
				"https://old.com/": page,
			},
			domains: {
				"young.com": () => Response.json(registration(young)),
				"old.com": () => Response.json(registration("1995-08-14T04:00:00Z")),
			},
		});
		const { links } = await checkLinks(
			["https://docs.young.com/a", "https://young.com/b", "https://old.com/"],
			{ checkDomainAge: true, fetchImpl },
		);
		expect(links.map((l) => [l.status, l.domain, l.signals])).toEqual([
			["reachable", { name: "young.com", registeredAt: young }, ["new-domain"]],
			["reachable", { name: "young.com", registeredAt: young }, ["new-domain"]],
			[
				"reachable",
				{ name: "old.com", registeredAt: "1995-08-14T04:00:00.000Z" },
				[],
			],
		]);
		expect(lookups.filter((l) => l.hostname === "data.iana.org")).toHaveLength(
			1,
		);
	});

	it("does not take the age of a public suffix for that of the domain", async () => {
		const old = () => Response.json(registration("2017-01-17T00:00:00Z"));
		const young = daysAgo(5);
		const urls = ["https://www.shop.co.uk/"];
		const pages = {
			[urls[0]]: () => htmlResponse("<head><title>Shop</title></head>"),
		};

		const found = services({
			pages,
			domains: {
				"co.uk": old,
				"shop.co.uk": () => Response.json(registration(young)),
			},
		});
		const first = await checkLinks(urls, {
			checkDomainAge: true,
			fetchImpl: found.fetchImpl,
		});
		expect(first.links[0].domain).toEqual({
			name: "shop.co.uk",
			registeredAt: young,
		});

		const throttled = services({
			pages,
			domains: {
				"co.uk": old,
				"shop.co.uk": () => new Response(null, { status: 429 }),
			},
		});
		const second = await checkLinks(urls, {
			checkDomainAge: true,
			fetchImpl: throttled.fetchImpl,
		});
		expect(second.links[0].domain).toBeNull();
	});

	it("uses the newer domain of a redirect and answers null when a registry has no date", async () => {
		const young = daysAgo(3);
		const { fetchImpl } = services({
			pages: {
				"https://old.com/go": () =>
					new Response(null, {
						status: 302,
						headers: { location: "https://young.com/landing" },
					}),
				"https://young.com/landing": () =>
					htmlResponse("<head><title>Landing</title></head>"),
				"https://example.de/": () =>
					htmlResponse("<head><title>Beispiel</title></head>"),
				"https://dateless.com/": () =>
					htmlResponse("<head><title>No date</title></head>"),
			},
			domains: {
				"old.com": () => Response.json(registration("1999-01-01T00:00:00Z")),
				"young.com": () => Response.json(registration(young)),
				"dateless.com": () => Response.json({}),
			},
		});
		const { links } = await checkLinks(
			["https://old.com/go", "https://example.de/", "https://dateless.com/"],
			{ checkDomainAge: true, fetchImpl },
		);
		expect(links[0].domain?.name).toBe("young.com");
		expect(links[0].signals).toContain("new-domain");
		expect(links[1].domain).toBeNull();
		expect(links[2].domain).toBeNull();
	});

	it("rejects when the caller aborts during a lookup", async () => {
		const controller = new AbortController();
		const { fetchImpl } = services({
			archive: () => {
				controller.abort(new Error("stopped"));
				throw controller.signal.reason;
			},
		});
		await expect(
			checkLinks(["https://example.com/gone"], {
				checkArchive: true,
				signal: controller.signal,
				fetchImpl,
			}),
		).rejects.toThrow("stopped");
	});
});

describe("checkLinksStream()", () => {
	it("passes chunks through immediately while verifying chunk-split links on a side channel", async () => {
		let resolveSlowFetch!: () => void;
		const slowGate = new Promise<void>((resolve) => {
			resolveSlowFetch = resolve;
		});

		const fetchMock = vi.fn(async (input: string | URL | Request) => {
			const url = String(input);
			await slowGate;
			if (url.includes("dead")) return htmlResponse("<head></head>", 404);
			return htmlResponse("<head><title>Guide</title></head>", 200);
		});

		async function* tokenStream() {
			yield "Check [the guide](https://ex";
			yield "ample.com/gu";
			yield "ide) and ```\nhttps://code.example.com/ignored\n``` plus ";
			yield "https://example.com/dead";
		}

		const verdicts: LinkCheckResult[] = [];
		const checked = checkLinksStream(tokenStream(), {
			fetchImpl: fetchMock,
			onVerdict(v) {
				verdicts.push(v);
			},
		});

		// Stream must complete WITHOUT waiting for slowGate (0ms pass-through!)
		let output = "";
		for await (const chunk of checked.stream) {
			output += chunk;
		}
		expect(output).toBe(
			"Check [the guide](https://example.com/guide) and ```\nhttps://code.example.com/ignored\n``` plus https://example.com/dead",
		);
		expect(verdicts).toHaveLength(0);

		// Now let the network finish
		resolveSlowFetch();
		const summary = await checked.result;
		expect(summary.links.map((l) => [l.url, l.status])).toEqual([
			["https://example.com/guide", "reachable"],
			["https://example.com/dead", "dead"],
		]);
		expect(verdicts).toHaveLength(2);
	});

	it("accepts Web ReadableStream<string> and settles result on early break", async () => {
		const fetchMock = vi.fn(async () =>
			htmlResponse("<head><title>Streamed</title></head>", 200),
		);
		const readable = new ReadableStream<string>({
			start(controller) {
				controller.enqueue("First [one](https://example.com/1) ");
				controller.enqueue("Second [two](https://example.com/2)");
				controller.close();
			},
		});

		const checked = checkLinksStream(readable, { fetchImpl: fetchMock });
		for await (const _chunk of checked.stream) {
			break;
		}
		const summary = await checked.result;
		expect(summary.links.map((l) => [l.url, l.status])).toEqual([
			["https://example.com/1", "reachable"],
		]);
	});

	it("supports reader-only streams and propagates upstream stream errors", async () => {
		const fetchMock = vi.fn(async () =>
			htmlResponse("<head><title>Reader</title></head>", 200),
		);
		const chunks = ["Look at <https://example.com/reader>."];
		let released = false;
		const readerOnlyStream = {
			getReader() {
				let idx = 0;
				return {
					async read() {
						if (idx < chunks.length) {
							return { done: false as const, value: chunks[idx++] };
						}
						return { done: true as const, value: undefined };
					},
					releaseLock() {
						released = true;
					},
				};
			},
		} as unknown as ReadableStream<string>;

		const ok = checkLinksStream(readerOnlyStream, { fetchImpl: fetchMock });
		let out = "";
		for await (const c of ok.stream) out += c;
		expect(out).toBe("Look at <https://example.com/reader>.");
		expect(released).toBe(true);
		expect((await ok.result).summary.reachable).toBe(1);

		async function* failingStream() {
			yield "Start ";
			throw new Error("stream exploded");
		}
		const broken = checkLinksStream(failingStream(), { fetchImpl: fetchMock });
		// Attach rejection handler before iterating to avoid unhandled rejection
		const resultRejection = broken.result.catch((e) => e);
		await expect(async () => {
			for await (const _c of broken.stream) {
				// consume
			}
		}).rejects.toThrow("stream exploded");
		expect((await resultRejection).message).toBe("stream exploded");
	});
});

describe("rewriteLinks()", () => {
	it("downgrades dead markdown, bare, autolink, and reference links while keeping code blocks intact", async () => {
		expect(rewriteLinks("Plain text with no links.", [])).toBe(
			"Plain text with no links.",
		);

		const text = [
			"Read [Good](https://example.com/ok), [WAF](https://example.com/waf), [Dead](https://example.com/404), and [Soft](https://example.com/soft).",
			"Bare: https://example.com/404 and <https://example.com/404>",
			"[ref]: https://example.com/404",
			"`[Code](https://example.com/404)`",
		].join("\n");

		const results: LinkCheckResult[] = [
			{
				url: "https://example.com/ok",
				finalUrl: "https://example.com/ok",
				status: "reachable",
				cited: false,
				statusCode: 200,
				errorCode: null,
				signals: [],
				preview: null,
			},
			{
				url: "https://example.com/waf",
				finalUrl: "https://example.com/waf",
				status: "unverifiable",
				cited: false,
				statusCode: 403,
				errorCode: null,
				signals: [],
				preview: null,
			},
			{
				url: "https://example.com/404",
				finalUrl: "https://example.com/404",
				status: "dead",
				cited: false,
				statusCode: 404,
				errorCode: null,
				signals: [],
				preview: null,
			},
			{
				url: "https://example.com/soft",
				finalUrl: "https://example.com/",
				status: "soft-404",
				cited: false,
				statusCode: 200,
				errorCode: null,
				signals: ["redirected-to-root"],
				preview: null,
			},
		];

		const rewritten = rewriteLinks(text, results, {
			bareReplacement: "[removed]",
		});
		expect(rewritten).toBe(
			[
				"Read [Good](https://example.com/ok), [WAF](https://example.com/waf), Dead, and Soft.",
				"Bare: [removed] and [removed]",
				"",
				"`[Code](https://example.com/404)`",
			].join("\n"),
		);
	});

	it("replaces many links in linear time", async () => {
		const url = "https://example.com/404";
		const count = 60_000;
		const { links } = await checkLinks([url], {
			fetchImpl: async () => htmlResponse("", 404),
		});
		expect(links[0].status).toBe("dead");

		const text = `${url} `.repeat(count);
		const start = performance.now();
		// Compare as a boolean: a diff of two texts this long would take minutes.
		expect(rewriteLinks(text, links) === " ".repeat(count)).toBe(true);
		expect(performance.now() - start).toBeLessThan(2000);
	});
});

describe("sanitizeForAgent()", () => {
	it("strips invisible unicode tag chars, bidi overrides, control chars, caps lengths, and flags punycode", () => {
		const hostile =
			`Hello\u0007\u202EWorld${String.fromCodePoint(0xe0049, 0xe0067, 0xe006e)}\u200B ` +
			"x".repeat(300);

		const safe = sanitizeForAgent(
			{
				url: "https://xn--pple-43d.com/page",
				statusCode: 200,
				title: hostile,
				description: "Desc\u202A\u0000 text",
				image: "https://example.com/img.png",
				imageSource: null,
				imageAlt: null,
				imageWidth: null,
				imageHeight: null,
				imageType: null,
				siteName: "\u200B\u0007",
				favicon: "https://example.com/favicon.ico",
				mediaType: "article",
				canonicalUrl: "https://xn--pple-43d.com/page",
				author: null,
				locale: null,
				lang: "en",
				publishedDate: "2026-12-06",
				keywords: null,
				video: null,
				videoType: null,
				audio: null,
				twitterCard: null,
				twitterSite: null,
				twitterCreator: null,
				twitterPlayer: null,
				twitterPlayerStream: null,
				themeColor: null,
				oEmbedUrl: null,
				markdownUrl: "https://example.com/page.md",
				challenged: false,
				truncated: false,
			},
			{ maxTitleLength: 40, maxDescriptionLength: 20 },
		);

		expect(safe.untrustedExternalMetadata).toBe(true);
		expect(safe.title).toBe(`HelloWorld ${"x".repeat(29)}`);
		expect(safe.description).toBe("Desc text");
		expect(safe.siteName).toBeNull();
		expect(safe.markdownUrl).toBe("https://example.com/page.md");
		expect(safe.signals).toEqual(
			expect.arrayContaining(["invisible-unicode", "punycode-host"]),
		);
	});
});
