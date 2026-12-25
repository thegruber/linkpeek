import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { LinkpeekError } from "../src/errors.js";
import { extractMetaRefreshUrl, parseHTML } from "../src/parse.js";

const fixturesDir = resolve(import.meta.dirname, "fixtures");

function loadFixture(name: string): string {
	return readFileSync(resolve(fixturesDir, name), "utf-8");
}

const BASE = "https://example.com/test-page";

describe("parseHTML", () => {
	describe("og-standard.html", () => {
		const result = parseHTML(loadFixture("og-standard.html"), BASE);

		it("extracts og:title", () => {
			expect(result.title).toBe("The Open Graph Title");
		});

		it("extracts og:description", () => {
			expect(result.description).toBe(
				"A description for the open graph protocol.",
			);
		});

		it("extracts og:image", () => {
			expect(result.image).toBe("https://example.com/images/og-photo.jpg");
		});

		it("extracts og:site_name", () => {
			expect(result.siteName).toBe("Example Site");
		});

		it("extracts og:type as mediaType", () => {
			expect(result.mediaType).toBe("article");
		});

		it("uses og:url for canonicalUrl", () => {
			expect(result.canonicalUrl).toBe(
				"https://example.com/articles/og-standard",
			);
		});

		it("extracts og:locale", () => {
			expect(result.locale).toBe("en_US");
		});

		it("extracts lang from html element", () => {
			expect(result.lang).toBe("en");
		});
	});

	describe("twitter-card.html", () => {
		const result = parseHTML(loadFixture("twitter-card.html"), BASE);

		it("extracts twitter:card", () => {
			expect(result.twitterCard).toBe("summary_large_image");
		});

		it("extracts twitter:site", () => {
			expect(result.twitterSite).toBe("@examplesite");
		});

		it("extracts title from twitter:title", () => {
			expect(result.title).toBe("Twitter Card Title");
		});

		it("extracts description from twitter:description", () => {
			expect(result.description).toBe(
				"Description from twitter card meta tags.",
			);
		});

		it("extracts image from twitter:image", () => {
			expect(result.image).toBe(
				"https://example.com/images/twitter-banner.jpg",
			);
		});
	});

	describe("json-ld-article.html", () => {
		const result = parseHTML(loadFixture("json-ld-article.html"), BASE);

		it("extracts author from JSON-LD", () => {
			expect(result.author).toBe("Jane Doe");
		});

		it("extracts datePublished from JSON-LD", () => {
			expect(result.publishedDate).toBe("2025-06-15T08:00:00Z");
		});

		it("extracts image from JSON-LD ImageObject", () => {
			expect(result.image).toBe("https://example.com/images/json-ld-hero.jpg");
		});

		it("prefers the <title> tag over the JSON-LD headline", () => {
			expect(result.title).toBe("JSON-LD Article");
		});

		it("extracts description from JSON-LD", () => {
			expect(result.description).toBe(
				"A deep dive into structured data with JSON-LD.",
			);
		});

		it("extracts publisher as siteName from JSON-LD", () => {
			expect(result.siteName).toBe("Tech Journal");
		});
	});

	describe("json-ld-graph.html", () => {
		const result = parseHTML(loadFixture("json-ld-graph.html"), BASE);

		it("prefers the <title> tag over @graph entity names", () => {
			expect(result.title).toBe("JSON-LD Graph Page");
		});

		it("uses the @graph WebSite name as the site name", () => {
			expect(result.siteName).toBe("Graph Site");
		});

		it("extracts description from BlogPosting in graph", () => {
			expect(result.description).toBe(
				"Description from the graph blog posting.",
			);
		});

		it("extracts image from BlogPosting in graph", () => {
			expect(result.image).toBe("https://example.com/images/graph-post.jpg");
		});

		it("extracts author from BlogPosting in graph", () => {
			expect(result.author).toBe("John Smith");
		});

		it("extracts datePublished from BlogPosting in graph", () => {
			expect(result.publishedDate).toBe("2025-09-01T12:00:00Z");
		});
	});

	describe("minimal.html", () => {
		const result = parseHTML(loadFixture("minimal.html"), BASE);

		it("extracts title from <title> tag", () => {
			expect(result.title).toBe("Minimal Page Title");
		});

		it("extracts description from meta description", () => {
			expect(result.description).toBe(
				"A simple page with only basic meta tags.",
			);
		});

		it("derives siteName from hostname", () => {
			expect(result.siteName).toBe("example.com");
		});

		it("defaults mediaType to website", () => {
			expect(result.mediaType).toBe("website");
		});

		it("has null for OG/Twitter-specific fields", () => {
			expect(result.twitterCard).toBeNull();
			expect(result.twitterSite).toBeNull();
			expect(result.locale).toBeNull();
			expect(result.video).toBeNull();
		});
	});

	describe("recipe-blog.html", () => {
		const result = parseHTML(loadFixture("recipe-blog.html"), BASE);

		it("extracts keywords from meta tag", () => {
			expect(result.keywords).toEqual([
				"cookies",
				"chocolate",
				"baking",
				"dessert",
				"recipe",
			]);
		});

		it("extracts first image from JSON-LD image array", () => {
			expect(result.image).toBe("https://example.com/images/cookies-wide.jpg");
		});

		it("extracts title from JSON-LD name", () => {
			expect(result.title).toBe("Best Chocolate Chip Cookies");
		});

		it("extracts author from JSON-LD", () => {
			expect(result.author).toBe("Baker Bob");
		});
	});

	describe("all-fields.html", () => {
		const result = parseHTML(loadFixture("all-fields.html"), BASE);

		it("has OG title (takes priority over twitter)", () => {
			expect(result.title).toBe("All Fields OG Title");
		});

		it("has OG description", () => {
			expect(result.description).toBe("Full description from OG tags.");
		});

		it("has OG image", () => {
			expect(result.image).toBe("https://example.com/images/all-og.jpg");
		});

		it("has imageWidth and imageHeight", () => {
			expect(result.imageWidth).toBe(1200);
			expect(result.imageHeight).toBe(630);
		});

		it("has video", () => {
			expect(result.video).toBe("https://example.com/videos/intro.mp4");
		});

		it("has locale", () => {
			expect(result.locale).toBe("de_DE");
		});

		it("has publishedDate from article:published_time", () => {
			expect(result.publishedDate).toBe("2025-01-20T10:30:00Z");
		});

		it("has twitterCard and twitterSite", () => {
			expect(result.twitterCard).toBe("summary_large_image");
			expect(result.twitterSite).toBe("@allfields");
		});

		it("has themeColor", () => {
			expect(result.themeColor).toBe("#ff5500");
		});

		it("has keywords", () => {
			expect(result.keywords).toEqual([
				"test",
				"all",
				"fields",
				"comprehensive",
			]);
		});

		it("has canonicalUrl from <link rel=canonical>", () => {
			expect(result.canonicalUrl).toBe(
				"https://example.com/all-fields-canonical",
			);
		});

		it("has siteName from og:site_name", () => {
			expect(result.siteName).toBe("All Fields Site");
		});

		it("has favicon from apple-touch-icon (higher priority size)", () => {
			expect(result.favicon).toBe("https://example.com/apple-icon-180.png");
		});

		it("has author from JSON-LD (fallback from meta author)", () => {
			// JSON-LD author is checked first in the code
			expect(result.author).toBe("JSON-LD Author");
		});

		it("has imageAlt from og:image:alt", () => {
			expect(result.imageAlt).toBe("OG image alt text");
		});

		it("has twitterCreator", () => {
			expect(result.twitterCreator).toBe("@fieldauthor");
		});

		it("defaults statusCode to 0 for parseHTML", () => {
			expect(result.statusCode).toBe(0);
		});
	});

	describe("empty.html", () => {
		const result = parseHTML(loadFixture("empty.html"), BASE);

		it("returns null title", () => {
			expect(result.title).toBeNull();
		});

		it("returns null description", () => {
			expect(result.description).toBeNull();
		});

		it("returns null image", () => {
			expect(result.image).toBeNull();
		});

		it("derives siteName from hostname", () => {
			expect(result.siteName).toBe("example.com");
		});

		it("defaults mediaType to website", () => {
			expect(result.mediaType).toBe("website");
		});

		it("provides default favicon", () => {
			expect(result.favicon).toBe("https://example.com/favicon.ico");
		});

		it("returns null for optional fields", () => {
			expect(result.locale).toBeNull();
			expect(result.video).toBeNull();
			expect(result.twitterCard).toBeNull();
			expect(result.themeColor).toBeNull();
			expect(result.keywords).toBeNull();
			expect(result.author).toBeNull();
			expect(result.publishedDate).toBeNull();
		});
	});
});

describe("extractMetaRefreshUrl", () => {
	it("extracts redirect URL from meta refresh tag", () => {
		const html = loadFixture("meta-refresh.html");
		const url = extractMetaRefreshUrl(html, BASE);
		expect(url).toBe("https://example.com/destination");
	});

	it("returns null when no meta refresh exists", () => {
		const html = loadFixture("minimal.html");
		expect(extractMetaRefreshUrl(html, BASE)).toBeNull();
	});

	it("resolves relative meta refresh URLs", () => {
		const html = '<meta http-equiv="refresh" content="5; url=/new-page">';
		expect(extractMetaRefreshUrl(html, BASE)).toBe(
			"https://example.com/new-page",
		);
	});

	it("resolves relative refresh targets against the document base URL", () => {
		const html = `<html><head>
			<base href="javascript:alert(1)">
			<base href="https://redirects.example.net/paths/">
			<meta http-equiv="refresh" content="0; url=next">
		</head></html>`;

		expect(extractMetaRefreshUrl(html, BASE)).toBe(
			"https://redirects.example.net/paths/next",
		);
	});

	it("extracts meta refresh URLs regardless of attribute order", () => {
		const html = '<meta content="0; url=/new-page" http-equiv="refresh">';
		expect(extractMetaRefreshUrl(html, BASE)).toBe(
			"https://example.com/new-page",
		);
	});

	it("ignores slow refreshes that are not redirects", () => {
		const html = '<meta http-equiv="refresh" content="30; url=/slow-reload">';
		expect(extractMetaRefreshUrl(html, BASE)).toBeNull();
		const daily = '<meta http-equiv="refresh" content="86400;url=/daily">';
		expect(extractMetaRefreshUrl(daily, BASE)).toBeNull();
	});

	it("accepts comma-separated refresh content", () => {
		const html = '<meta http-equiv="refresh" content="0, url=/comma-page">';
		expect(extractMetaRefreshUrl(html, BASE)).toBe(
			"https://example.com/comma-page",
		);
	});

	it("ignores meta refresh tags after the head boundary", () => {
		const explicitBody = `<html><head><title>Article</title></head><body>
			<meta http-equiv="refresh" content="0; url=/body-refresh">
		</body></html>`;
		const implicitBody = `<html><head><title>Article</title><main>
			<meta http-equiv="refresh" content="0; url=/implicit-body-refresh">
		</main></html>`;

		expect(extractMetaRefreshUrl(explicitBody, BASE)).toBeNull();
		expect(extractMetaRefreshUrl(implicitBody, BASE)).toBeNull();
	});
});

describe("entity handling (single decode)", () => {
	it("does not decode entities twice", () => {
		const html = `<html><head>
			<meta property="og:title" content="X &amp;amp; Y">
		</head></html>`;
		const result = parseHTML(html, BASE);
		expect(result.title).toBe("X &amp; Y");
	});

	it("does not crash on resurrected out-of-range numeric entities", () => {
		const html = `<html><head>
			<meta property="og:title" content="&amp;#x110000;">
		</head></html>`;
		const result = parseHTML(html, BASE);
		expect(result.title).toBe("&#x110000;");
	});

	it("decodes normally-encoded entities exactly once", () => {
		const html = `<html><head>
			<meta property="og:title" content="Tom &amp; Jerry">
			<title>A &lt; B</title>
		</head></html>`;
		const result = parseHTML(html, BASE);
		expect(result.title).toBe("Tom & Jerry");
	});
});

describe("JSON-LD @graph robustness", () => {
	it("recognizes JSON-LD MIME types case-insensitively", () => {
		const html = `<html><head>
			<script type="Application/LD+JSON">{"name":"Mixed-case JSON-LD"}</script>
		</head></html>`;
		const result = parseHTML(html, BASE);
		expect(result.title).toBe("Mixed-case JSON-LD");
	});

	it("extracts from an object-valued @graph without dropping the script", () => {
		const html = `<html><head>
			<script type="application/ld+json">{"@graph": {"name": "Solo Node", "description": "From graph object"}}</script>
		</head></html>`;
		const result = parseHTML(html, BASE);
		expect(result.title).toBe("Solo Node");
		expect(result.description).toBe("From graph object");
	});

	it("finds the content entity inside @graph when the root has none", () => {
		const html = `<html><head>
			<script type="application/ld+json">{"@context": "https://schema.org", "@graph": [{"@type": "BlogPosting", "headline": "Graph headline", "description": "Graph description"}]}</script>
		</head></html>`;
		const result = parseHTML(html, BASE);
		expect(result.title).toBe("Graph headline");
		expect(result.description).toBe("Graph description");
	});
});

describe("implicit body detection", () => {
	it("treats the first flow-content element as the start of the body", () => {
		const html = `<html><title>T</title><p>text</p><img src="/hero.jpg" width="800" height="600">`;
		const result = parseHTML(html, BASE, { includeBodyContent: true });
		expect(result.image).toBe("https://example.com/hero.jpg");
		expect(result.imageWidth).toBe(800);
		expect(result.imageHeight).toBe(600);
	});

	it("keeps body image sizes only when they are plain numbers for the chosen image", () => {
		const sized = parseHTML(
			'<head></head><body><img src="/a.jpg" width="120px" height="90"></body>',
			BASE,
			{ includeBodyContent: true },
		);
		expect(sized.imageWidth).toBeNull();
		expect(sized.imageHeight).toBe(90);

		const og = parseHTML(
			'<head><meta property="og:image" content="/og.jpg"></head><body><img src="/b.jpg" width="800" height="600"></body>',
			BASE,
			{ includeBodyContent: true },
		);
		expect(og.image).toBe("https://example.com/og.jpg");
		expect(og.imageWidth).toBeNull();
		expect(og.imageHeight).toBeNull();
	});

	it.each([
		["og", '<meta property="og:image" content="/i.jpg">'],
		["og", '<meta property="og:image:secure_url" content="/i.jpg">'],
		["twitter", '<meta name="twitter:image" content="/i.jpg">'],
		[
			"json-ld",
			'<script type="application/ld+json">{"@type":"Article","headline":"T","image":"/i.jpg"}</script>',
		],
		["link", '<link rel="image_src" href="/i.jpg">'],
		["microdata", '<meta itemprop="image" content="/i.jpg">'],
		["body", ""],
	])("reports imageSource %s", (source, head) => {
		const result = parseHTML(
			`<head>${head}</head><body><img src="/i.jpg" width="1" height="600"><img src="/i.jpg" width="640" height="480"></body>`,
			BASE,
			{ includeBodyContent: true },
		);
		expect(result.image).toBe("https://example.com/i.jpg");
		expect(result.imageSource).toBe(source);
	});

	it("gives body dimensions only to an image that came from the body", () => {
		const html =
			'<head><link rel="image_src" href="/i.jpg"></head><body><img src="/i.jpg" width="640" height="480"></body>';
		const result = parseHTML(html, BASE, { includeBodyContent: true });
		expect(result.imageSource).toBe("link");
		expect(result.imageWidth).toBeNull();
		expect(result.imageHeight).toBeNull();
	});

	it.each([
		[
			"of the chosen og:image",
			'<meta property="og:image" content="http://example.com/a.gif"><meta property="og:image:type" content="image/gif"><meta property="og:image" content="/b.png"><meta property="og:image:type" content=" image/png ">',
			"image/png",
		],
		[
			"of a lone og:image:secure_url",
			'<meta property="og:image:secure_url" content="/i.jpg"><meta property="og:image:type" content="image/jpeg">',
			"image/jpeg",
		],
		[
			"not of another og:image",
			'<meta property="og:image" content="/a.jpg"><meta property="og:image" content="/b.png"><meta property="og:image:type" content="image/png">',
			null,
		],
		[
			"not of an unsafe og:image",
			'<meta property="og:image" content="javascript:alert(1)"><meta property="og:image:type" content="image/png"><meta name="twitter:image" content="/t.jpg">',
			null,
		],
		["without an image", '<meta property="og:image:type" content="x/y">', null],
	])("reports imageType %s", (_case, head, expected) => {
		expect(parseHTML(`<head>${head}</head>`, BASE).imageType).toBe(expected);
	});

	it("stops scanning a body that nests endlessly", () => {
		const page = `<head><title>Deep</title></head><body>${"<b>".repeat(600_000)}<img src="/i.jpg">`;
		const start = performance.now();
		const result = parseHTML(page, BASE, { includeBodyContent: true });
		expect(result.title).toBe("Deep");
		expect(result.image).toBeNull();
		expect(performance.now() - start).toBeLessThan(1000);
	});

	it("reads a body image below a thousand open elements", () => {
		const page = `<body>${"<b>".repeat(1_000)}<img src="/i.jpg">`;
		const result = parseHTML(page, BASE, { includeBodyContent: true });
		expect(result.image).toBe("https://example.com/i.jpg");
	});

	it("reports no imageSource without an image", () => {
		const html =
			'<head><meta property="og:image" content="javascript:alert(1)"></head>';
		expect(parseHTML(html, BASE).imageSource).toBeNull();
	});

	it("ignores meta tags after the first flow-content element", () => {
		const html = `<html><p>content</p><meta property="og:title" content="Late Title">`;
		const result = parseHTML(html, BASE);
		expect(result.title).toBeNull();
	});
});

describe("fallback chain", () => {
	it("og:title takes priority over twitter:title", () => {
		const html = `<!DOCTYPE html><html><head>
			<meta property="og:title" content="OG Title">
			<meta name="twitter:title" content="Twitter Title">
			<title>HTML Title</title>
		</head><body></body></html>`;
		const result = parseHTML(html, BASE);
		expect(result.title).toBe("OG Title");
	});

	it("twitter:title is used when og:title is absent", () => {
		const html = `<!DOCTYPE html><html><head>
			<meta name="twitter:title" content="Twitter Title">
			<title>HTML Title</title>
		</head><body></body></html>`;
		const result = parseHTML(html, BASE);
		expect(result.title).toBe("Twitter Title");
	});

	it("<title> beats JSON-LD when OG and Twitter titles are absent", () => {
		const html = `<!DOCTYPE html><html><head>
			<title>HTML Title</title>
			<script type="application/ld+json">{"name":"JSON-LD Name"}</script>
		</head><body></body></html>`;
		const result = parseHTML(html, BASE);
		expect(result.title).toBe("HTML Title");
	});

	it("JSON-LD name is used when there is no title tag", () => {
		const html = `<!DOCTYPE html><html><head>
			<script type="application/ld+json">{"name":"JSON-LD Name"}</script>
		</head><body></body></html>`;
		const result = parseHTML(html, BASE);
		expect(result.title).toBe("JSON-LD Name");
	});

	it("falls back to <title> tag when all else is absent", () => {
		const html = `<!DOCTYPE html><html><head>
			<title>HTML Title</title>
		</head><body></body></html>`;
		const result = parseHTML(html, BASE);
		expect(result.title).toBe("HTML Title");
	});
});

describe("duplicate metadata precedence", () => {
	it("keeps the first Open Graph value for duplicate tags", () => {
		const html = `<!DOCTYPE html><html><head>
			<meta property="og:title" content="First Title">
			<meta property="og:title" content="Second Title">
			<meta property="og:image" content="https://example.com/first.jpg">
			<meta property="og:image" content="https://example.com/second.jpg">
		</head></html>`;
		const result = parseHTML(html, BASE);
		expect(result.title).toBe("First Title");
		expect(result.image).toBe("https://example.com/first.jpg");
	});

	it("does not inherit metadata from Object.prototype", () => {
		Object.defineProperty(Object.prototype, "og:title", {
			configurable: true,
			value: "Polluted title",
		});
		try {
			const result = parseHTML("<title>Document title</title>", BASE);
			expect(result.title).toBe("Document title");
		} finally {
			Reflect.deleteProperty(Object.prototype, "og:title");
		}
	});
});

describe("adversarial metadata", () => {
	it("parses long invalid icon sizes without polynomial backtracking", () => {
		const sizes = "9".repeat(20_000);
		const html = `<html><head><link rel="icon" href="/icon.png" sizes="${sizes}"></head></html>`;

		const result = parseHTML(html, BASE);

		expect(result.favicon).toBe("https://example.com/icon.png");
	});
});

describe("ideographic space", () => {
	it("keeps U+3000 inside Japanese titles", () => {
		const result = parseHTML(
			"<head><title>ルミルミ\u3000ノストル</title></head>",
			BASE,
		);
		expect(result.title).toBe("ルミルミ\u3000ノストル");
	});

	it("still collapses ordinary whitespace around it", () => {
		const result = parseHTML(
			"<head><title>  A \n\t B\u3000C  </title></head>",
			BASE,
		);
		expect(result.title).toBe("A B\u3000C");
	});
});

describe("twitter player", () => {
	it("returns the player and stream URLs, resolved and http(s) only", () => {
		const result = parseHTML(
			`<head>
				<meta name="twitter:card" content="player">
				<meta name="twitter:player" content="/embed/123">
				<meta property="twitter:player:stream" content="https://cdn.example.com/123.mp4">
			</head>`,
			BASE,
		);
		expect(result.twitterPlayer).toBe(new URL("/embed/123", BASE).href);
		expect(result.twitterPlayerStream).toBe("https://cdn.example.com/123.mp4");
	});

	it("drops unsafe player URLs and is null when absent", () => {
		const unsafe = parseHTML(
			`<head><meta name="twitter:player" content="javascript:alert(1)"></head>`,
			BASE,
		);
		expect(unsafe.twitterPlayer).toBeNull();
		expect(unsafe.twitterPlayerStream).toBeNull();
	});
});

describe("video type", () => {
	it("returns og:video:type with the video", () => {
		const html = `<html><head>
			<meta property="og:video" content="https://cdn.example.com/clip.mp4">
			<meta property="og:video:type" content=" video/mp4 ">
		</head></html>`;
		const result = parseHTML(html, BASE);
		expect(result.video).toBe("https://cdn.example.com/clip.mp4");
		expect(result.videoType).toBe("video/mp4");
	});

	it("is null without a usable video URL", () => {
		const typeOnly = parseHTML(
			`<head><meta property="og:video:type" content="video/mp4"></head>`,
			BASE,
		);
		expect(typeOnly.videoType).toBeNull();

		const unsafeVideo = parseHTML(
			`<head>
				<meta property="og:video" content="javascript:alert(1)">
				<meta property="og:video:type" content="video/mp4">
			</head>`,
			BASE,
		);
		expect(unsafeVideo.video).toBeNull();
		expect(unsafeVideo.videoType).toBeNull();
	});

	it("is null when the page declares no type", () => {
		const result = parseHTML(
			`<head><meta property="og:video" content="https://cdn.example.com/clip.mp4"></head>`,
			BASE,
		);
		expect(result.videoType).toBeNull();
	});
});

describe("safe metadata URL resolution", () => {
	it("resolves relative metadata against the document base URL", () => {
		const html = `<html><head>
			<base href="javascript:alert(1)">
			<base href="https://cdn.example.net/articles/">
			<base href="https://ignored.example.org/">
			<meta property="og:image" content="hero.jpg">
			<meta property="og:video" content="video.mp4">
			<meta property="og:audio" content="audio.mp3">
			<link rel="canonical" href="story">
			<link rel="icon" href="icon.png">
			<link rel="alternate" type="application/json+oembed" href="oembed.json">
		</head></html>`;

		const result = parseHTML(html, BASE);

		expect(result.image).toBe("https://cdn.example.net/articles/hero.jpg");
		expect(result.video).toBe("https://cdn.example.net/articles/video.mp4");
		expect(result.audio).toBe("https://cdn.example.net/articles/audio.mp3");
		expect(result.canonicalUrl).toBe("https://cdn.example.net/articles/story");
		expect(result.favicon).toBe("https://cdn.example.net/articles/icon.png");
		expect(result.oEmbedUrl).toBe(
			"https://cdn.example.net/articles/oembed.json",
		);
	});

	it("drops unsafe URL schemes from extracted media fields", () => {
		const html = `<!DOCTYPE html><html><head>
			<meta property="og:image" content="javascript:alert(1)">
			<meta property="og:video" content="data:text/html,unsafe">
			<meta property="og:audio" content="file:///tmp/audio.mp3">
			<link rel="icon" href="javascript:alert(2)">
			<link rel="alternate" type="application/json+oembed" href="data:application/json,{}">
		</head></html>`;
		const result = parseHTML(html, BASE);
		expect(result.image).toBeNull();
		expect(result.video).toBeNull();
		expect(result.audio).toBeNull();
		expect(result.favicon).toBe("https://example.com/favicon.ico");
		expect(result.oEmbedUrl).toBeNull();
	});

	it("drops extracted URLs with embedded credentials", () => {
		const html = `<!DOCTYPE html><html><head>
			<meta property="og:image" content="https://user:password@cdn.example.com/image.jpg">
			<link rel="canonical" href="https://user:password@example.com/private">
			<link rel="alternate" type="application/json+oembed" href="https://user:password@example.com/oembed">
		</head></html>`;
		const result = parseHTML(html, BASE);
		expect(result.image).toBeNull();
		expect(result.canonicalUrl).toBe(BASE);
		expect(result.oEmbedUrl).toBeNull();
	});

	it("falls back when canonical URLs use unsafe schemes", () => {
		const html = `<!DOCTYPE html><html><head>
			<link rel="canonical" href="javascript:alert(1)">
			<meta property="og:url" content="/safe-canonical">
		</head></html>`;
		const result = parseHTML(html, BASE);
		expect(result.canonicalUrl).toBe("https://example.com/safe-canonical");
	});

	it("rejects unsafe base URLs instead of inventing a fallback origin", () => {
		expect(() =>
			parseHTML(
				"<html><head><title>Unsafe Base</title></head></html>",
				"javascript:alert(1)",
			),
		).toThrow(LinkpeekError);
	});
});

describe("dublin-core.html", () => {
	const result = parseHTML(loadFixture("dublin-core.html"), BASE);

	it("extracts title from dc.title", () => {
		expect(result.title).toBe("Dublin Core Research Paper");
	});

	it("extracts description from dc.description", () => {
		expect(result.description).toBe(
			"A study on metadata standards for academic publishing.",
		);
	});

	it("extracts author from dc.creator", () => {
		expect(result.author).toBe("Dr. Jane Smith");
	});

	it("extracts publishedDate from dc.date", () => {
		expect(result.publishedDate).toBe("2024-03-15");
	});
});

describe("dublin-core dcterms variants", () => {
	it("extracts from dcterms.title when dc.title is absent", () => {
		const html = `<html><head>
			<meta name="dcterms.title" content="DCTERMS Title">
		</head></html>`;
		const result = parseHTML(html, BASE);
		expect(result.title).toBe("DCTERMS Title");
	});

	it("extracts from dcterms.description when dc.description is absent", () => {
		const html = `<html><head>
			<meta name="dcterms.description" content="DCTERMS Description">
		</head></html>`;
		const result = parseHTML(html, BASE);
		expect(result.description).toBe("DCTERMS Description");
	});

	it("extracts from dcterms.creator when dc.creator is absent", () => {
		const html = `<html><head>
			<meta name="dcterms.creator" content="DCTERMS Author">
		</head></html>`;
		const result = parseHTML(html, BASE);
		expect(result.author).toBe("DCTERMS Author");
	});

	it("extracts from dcterms.date when dc.date is absent", () => {
		const html = `<html><head>
			<meta name="dcterms.date" content="2024-06-01">
		</head></html>`;
		const result = parseHTML(html, BASE);
		expect(result.publishedDate).toBe("2024-06-01");
	});
});

describe("canonical-differs.html", () => {
	const result = parseHTML(
		loadFixture("canonical-differs.html"),
		"https://example.com/actual-fetched-url",
	);

	it("canonicalUrl comes from og:url", () => {
		expect(result.canonicalUrl).toBe("https://example.com/canonical-page");
	});
});

describe("oEmbed discovery", () => {
	it("extracts oEmbed JSON URL from link tag", () => {
		const html = `<html><head>
			<link rel="alternate" type="application/json+oembed"
				href="https://example.com/oembed?url=test&format=json">
		</head></html>`;
		const result = parseHTML(html, BASE);
		expect(result.oEmbedUrl).toBe(
			"https://example.com/oembed?url=test&format=json",
		);
	});

	it("extracts oEmbed XML URL from link tag", () => {
		const html = `<html><head>
			<link rel="alternate" type="text/xml+oembed"
				href="https://example.com/oembed?format=xml">
		</head></html>`;
		const result = parseHTML(html, BASE);
		expect(result.oEmbedUrl).toBe("https://example.com/oembed?format=xml");
	});

	it("returns null when no oEmbed link exists", () => {
		const html = "<html><head><title>No oEmbed</title></head></html>";
		const result = parseHTML(html, BASE);
		expect(result.oEmbedUrl).toBeNull();
	});

	it("resolves relative oEmbed URLs", () => {
		const html = `<html><head>
			<link rel="alternate" type="application/json+oembed"
				href="/oembed?url=test">
		</head></html>`;
		const result = parseHTML(html, BASE);
		expect(result.oEmbedUrl).toBe("https://example.com/oembed?url=test");
	});
});

describe("markdown alternate discovery", () => {
	it("extracts text/markdown alternate URL from link tag", () => {
		const html = `<html><head>
			<link rel="alternate" type="text/markdown" href="/docs/api.md">
		</head></html>`;
		const result = parseHTML(html, BASE);
		expect(result.markdownUrl).toBe("https://example.com/docs/api.md");
	});

	it("accepts text/markdown with charset and text/x-markdown", () => {
		const withCharset = `<html><head>
			<link rel="alternate" type="text/markdown; charset=utf-8" href="guide.md">
		</head></html>`;
		expect(
			parseHTML(withCharset, "https://example.com/docs/").markdownUrl,
		).toBe("https://example.com/docs/guide.md");

		const xMarkdown = `<html><head>
			<link rel="alternate" type="text/x-markdown" href="https://cdn.example.com/page.md">
		</head></html>`;
		expect(parseHTML(xMarkdown, BASE).markdownUrl).toBe(
			"https://cdn.example.com/page.md",
		);
	});

	it("keeps the first markdown alternate and ignores non-http(s) schemes", () => {
		const html = `<html><head>
			<link rel="alternate" type="text/markdown" href="javascript:alert(1)">
			<link rel="alternate" type="text/markdown" href="/first.md">
			<link rel="alternate" type="text/markdown" href="/second.md">
		</head></html>`;
		const result = parseHTML(html, BASE);
		expect(result.markdownUrl).toBe("https://example.com/first.md");
	});

	it("returns null when no markdown alternate exists", () => {
		const html = `<html><head>
			<link rel="alternate" type="application/rss+xml" href="/feed.xml">
		</head></html>`;
		expect(parseHTML(html, BASE).markdownUrl).toBeNull();
	});
});

describe("link rel token parsing", () => {
	it("handles multi-token rel values for canonical, icon, and oEmbed", () => {
		const html = `<html><head>
			<link rel="alternate canonical" href="/canonical-token">
			<link rel="icon shortcut" href="/favicon-token.ico">
			<link rel="alternate something" type="application/json+oembed" href="/oembed-token">
		</head></html>`;

		const result = parseHTML(html, BASE);

		expect(result.canonicalUrl).toBe("https://example.com/canonical-token");
		expect(result.favicon).toBe("https://example.com/favicon-token.ico");
		expect(result.oEmbedUrl).toBe("https://example.com/oembed-token");
	});
});

describe("itemprop image fallback", () => {
	it("extracts image from meta itemprop=image", () => {
		const html = `<html><head>
			<meta itemprop="image" content="/images/schema-image.jpg">
		</head></html>`;
		const result = parseHTML(html, BASE);
		expect(result.image).toBe("https://example.com/images/schema-image.jpg");
	});

	it("extracts image from link itemprop=image", () => {
		const html = `<html><head>
			<link itemprop="image" href="/images/link-schema.jpg">
		</head></html>`;
		const result = parseHTML(html, BASE);
		expect(result.image).toBe("https://example.com/images/link-schema.jpg");
	});

	it("og:image takes priority over itemprop image", () => {
		const html = `<html><head>
			<meta property="og:image" content="https://example.com/og.jpg">
			<meta itemprop="image" content="https://example.com/itemprop.jpg">
		</head></html>`;
		const result = parseHTML(html, BASE);
		expect(result.image).toBe("https://example.com/og.jpg");
	});
});

describe("json-ld-body.html — JSON-LD in body", () => {
	const result = parseHTML(loadFixture("json-ld-body.html"), BASE, {
		includeBodyContent: true,
	});

	it("keeps the <title> tag ahead of the body JSON-LD headline", () => {
		expect(result.title).toBe("Fallback Title");
	});

	it("extracts image from body JSON-LD", () => {
		expect(result.image).toBe("https://example.com/images/body-jsonld.jpg");
	});

	it("extracts first author from JSON-LD author array", () => {
		expect(result.author).toBe("Alice Johnson");
	});

	it("extracts publisher from body JSON-LD", () => {
		expect(result.siteName).toBe("Daily News");
	});
});

describe("body-image-fallback.html — first body <img>", () => {
	const result = parseHTML(loadFixture("body-image-fallback.html"), BASE, {
		includeBodyContent: true,
	});

	it("skips tracking pixel and data URIs, picks hero image", () => {
		expect(result.image).toBe("https://example.com/images/hero-photo.jpg");
	});
});

describe("includeBodyContent defaults to false", () => {
	it("stops tokenizing after the closing head tag", () => {
		const head = "<html><head><title>Head only</title></head>";
		const fullHtml = `${head}<body>${"content ".repeat(1000)}</body></html>`;
		const monitoredHtml = {
			length: fullHtml.length,
			charCodeAt(index: number) {
				if (index >= head.length) {
					throw new Error("body was tokenized");
				}
				return fullHtml.charCodeAt(index);
			},
			slice(start?: number, end?: number) {
				return fullHtml.slice(start, end);
			},
		} as unknown as string;

		expect(parseHTML(monitoredHtml, BASE).title).toBe("Head only");
	});

	it("body JSON-LD is skipped when includeBodyContent is not set", () => {
		const result = parseHTML(loadFixture("json-ld-body.html"), BASE);
		// Falls back to <title> tag in head, NOT the body JSON-LD headline
		expect(result.title).toBe("Fallback Title");
	});

	it("body <img> fallback is skipped when includeBodyContent is not set", () => {
		const result = parseHTML(loadFixture("body-image-fallback.html"), BASE);
		expect(result.image).toBeNull();
	});
});

describe("json-ld-contenturl.html — contentUrl extraction", () => {
	const result = parseHTML(loadFixture("json-ld-contenturl.html"), BASE);

	it("extracts image from contentUrl property", () => {
		expect(result.image).toBe(
			"https://example.com/images/content-url-photo.jpg",
		);
	});

	it("extracts author from creator field", () => {
		expect(result.author).toBe("Creator Field Author");
	});
});

describe("JSON-LD author edge cases", () => {
	it("handles author as string array", () => {
		const html = `<html><head>
			<script type="application/ld+json">{"author":["Alice","Bob"]}</script>
		</head></html>`;
		const result = parseHTML(html, BASE);
		expect(result.author).toBe("Alice");
	});

	it("handles author as array of objects with name", () => {
		const html = `<html><head>
			<script type="application/ld+json">{"author":[{"name":"Carol"}]}</script>
		</head></html>`;
		const result = parseHTML(html, BASE);
		expect(result.author).toBe("Carol");
	});

	it("handles creator field as fallback", () => {
		const html = `<html><head>
			<script type="application/ld+json">{"creator":"Dan Creator"}</script>
		</head></html>`;
		const result = parseHTML(html, BASE);
		expect(result.author).toBe("Dan Creator");
	});
});

describe("news-site author meta tags", () => {
	it("extracts author from sailthru.author", () => {
		const html = `<html><head>
			<meta name="sailthru.author" content="Sailthru Writer">
		</head></html>`;
		const result = parseHTML(html, BASE);
		expect(result.author).toBe("Sailthru Writer");
	});

	it("extracts author from parsely-author", () => {
		const html = `<html><head>
			<meta name="parsely-author" content="Parsely Writer">
		</head></html>`;
		const result = parseHTML(html, BASE);
		expect(result.author).toBe("Parsely Writer");
	});
});

describe("edge cases", () => {
	it("handles malformed HTML without crashing", () => {
		const html = `<html><head><meta property="og:title" content="Works">
			<meta name="description" content="still works">
			<title>unclosed title`;
		const result = parseHTML(html, BASE);
		expect(result.title).toBe("Works");
		expect(result.description).toBe("still works");
	});

	it("handles empty meta content gracefully", () => {
		const html = `<html><head>
			<meta property="og:title" content="">
			<meta property="og:image" content="">
			<title>Fallback</title>
		</head></html>`;
		const result = parseHTML(html, BASE);
		expect(result.title).toBe("Fallback");
		expect(result.image).toBeNull();
	});

	it("handles JSON-LD with non-object values", () => {
		const html = `<html><head>
			<script type="application/ld+json">"just a string"</script>
			<script type="application/ld+json">null</script>
			<script type="application/ld+json">42</script>
			<title>Safe</title>
		</head></html>`;
		const result = parseHTML(html, BASE);
		expect(result.title).toBe("Safe");
	});

	it("handles malformed JSON-LD without crashing", () => {
		const html = `<html><head>
			<script type="application/ld+json">{invalid json!!</script>
			<title>Still Works</title>
		</head></html>`;
		const result = parseHTML(html, BASE);
		expect(result.title).toBe("Still Works");
	});

	it("extracts JSON-LD graphs nested inside top-level arrays without recursion", () => {
		let data: unknown = { headline: "Nested article", image: "/nested.jpg" };
		for (let index = 0; index < 100; index++) data = [{ "@graph": [data] }];
		const result = parseHTML(
			`<head><script type="application/ld+json">${JSON.stringify(data)}</script></head>`,
			BASE,
		);
		expect(result).toMatchObject({
			title: "Nested article",
			image: "https://example.com/nested.jpg",
		});
	});

	it("handles duplicate meta tags (first wins)", () => {
		const html = `<html><head>
			<meta property="og:title" content="First">
			<meta property="og:title" content="Second">
		</head></html>`;
		const result = parseHTML(html, BASE);
		expect(result.title).toBe("First");
	});

	it("ignores meta tags after </head>", () => {
		const html = `<html><head>
			<meta property="og:title" content="In Head">
		</head><body>
			<meta property="og:description" content="In Body">
		</body></html>`;
		const result = parseHTML(html, BASE);
		expect(result.title).toBe("In Head");
		expect(result.description).toBeNull();
	});

	it("does not treat body metadata as head metadata when </head> is omitted", () => {
		const html = `<html><body>
			<meta property="og:title" content="Body Title">
			<meta name="description" content="Body description">
		</body></html>`;

		const result = parseHTML(html, BASE);

		expect(result.title).toBeNull();
		expect(result.description).toBeNull();
	});

	it("keeps image dimensions and alt text with their own Open Graph image", () => {
		const result = parseHTML(
			`<head>
			<meta property="og:image" content="/first.jpg">
			<meta property="og:image" content="/second.jpg">
			<meta property="og:image:width" content="640">
			<meta property="og:image:alt" content="Second image">
		</head>`,
			BASE,
		);
		expect(result).toMatchObject({
			image: "https://example.com/first.jpg",
			imageWidth: null,
			imageAlt: null,
		});
	});

	it.each(["-1", "120px", "1e3", "9".repeat(310)])(
		"rejects invalid image dimensions (%s)",
		(dimension) => {
			const result = parseHTML(
				`<head><meta property="og:image" content="/image.jpg"><meta property="og:image:width" content="${dimension}"><meta property="og:image:height" content="${dimension}"></head>`,
				BASE,
			);
			expect(result.imageWidth).toBeNull();
			expect(result.imageHeight).toBeNull();
		},
	);

	it.each(["image", "video", "audio"] as const)(
		"continues to a safe %s candidate after an unsafe URL",
		(field) => {
			const result = parseHTML(
				`<head><meta property="og:${field}" content="javascript:bad"><meta property="og:${field}:secure_url" content="https://cdn.example/safe"></head>`,
				BASE,
			);
			expect(result[field]).toBe("https://cdn.example/safe");
		},
	);

	it.each(["image", "video", "audio"] as const)(
		"prefers an https secure_url over an http og:%s",
		(field) => {
			const result = parseHTML(
				`<head><meta property="og:${field}" content="http://cdn.example/a"><meta property="og:${field}:secure_url" content="https://cdn.example/a"></head>`,
				"http://example.com/page",
			);
			expect(result[field]).toBe("https://cdn.example/a");
		},
	);

	it("prefers a later https og:image over an earlier http one", () => {
		const result = parseHTML(
			`<head><meta property="og:image" content="http://cdn.example/a.png"><meta property="og:image:width" content="10"><meta property="og:image" content="https://cdn.example/b.png"><meta property="og:image:width" content="20"></head>`,
			"http://example.com/page",
		);
		expect(result.image).toBe("https://cdn.example/b.png");
		expect(result.imageWidth).toBe(20);
	});

	it.each(["video", "audio"] as const)(
		"tries repeated %s URLs in order until one is safe",
		(field) => {
			const result = parseHTML(
				`<head><meta property="og:${field}" content="javascript:bad"><meta property="og:${field}" content="/safe"><meta property="og:${field}" content="/later"></head>`,
				BASE,
			);
			expect(result[field]).toBe("https://example.com/safe");
		},
	);

	it("uses a safe Twitter image when Open Graph is unsafe", () => {
		const result = parseHTML(
			'<head><meta property="og:image" content="data:bad"><meta property="og:image:alt" content="Wrong"><meta name="twitter:image" content="/twitter.jpg"><meta name="twitter:image:alt" content="Twitter image"></head>',
			BASE,
		);
		expect(result).toMatchObject({
			image: "https://example.com/twitter.jpg",
			imageAlt: "Twitter image",
		});
	});

	it("does not attach rejected Twitter alt text to a JSON-LD fallback", () => {
		const result = parseHTML(
			`<head>
			<meta property="og:image" content="javascript:bad">
			<meta name="twitter:image" content="data:bad">
			<meta name="twitter:image:alt" content="Rejected image">
			<script type="application/ld+json">{"image":"/json.jpg"}</script>
		</head>`,
			BASE,
		);
		expect(result).toMatchObject({
			image: "https://example.com/json.jpg",
			imageAlt: null,
		});
	});

	it("skips unsafe body images before selecting a fallback", () => {
		const result = parseHTML(
			'<head></head><body><img src="javascript:bad"><img src="/body.jpg"></body>',
			BASE,
			{ includeBodyContent: true },
		);
		expect(result.image).toBe("https://example.com/body.jpg");
	});

	it("handles non-numeric image dimensions", () => {
		const html = `<html><head>
			<meta property="og:image" content="https://example.com/img.jpg">
			<meta property="og:image:width" content="auto">
			<meta property="og:image:height" content="">
		</head></html>`;
		const result = parseHTML(html, BASE);
		expect(result.image).toBe("https://example.com/img.jpg");
		expect(result.imageWidth).toBeNull();
		expect(result.imageHeight).toBeNull();
	});

	it("prefers og:image:alt over twitter:image:alt", () => {
		const html = `<head>
			<meta property="og:image:alt" content="OG alt">
			<meta name="twitter:image:alt" content="Twitter alt">
		</head>`;
		const r = parseHTML(html, BASE);
		expect(r.imageAlt).toBe("OG alt");
	});

	it("falls back to twitter:image:alt when og:image:alt missing", () => {
		const html = `<head>
			<meta name="twitter:image:alt" content="Twitter alt fallback">
		</head>`;
		const r = parseHTML(html, BASE);
		expect(r.imageAlt).toBe("Twitter alt fallback");
	});

	it("returns null for imageAlt when absent", () => {
		const r = parseHTML(loadFixture("minimal.html"), BASE);
		expect(r.imageAlt).toBeNull();
	});

	it("returns null for twitterCreator when absent", () => {
		const r = parseHTML(loadFixture("minimal.html"), BASE);
		expect(r.twitterCreator).toBeNull();
	});

	it("extracts twitter:creator handle", () => {
		const html = `<head>
			<meta name="twitter:creator" content="@johndoe">
		</head>`;
		const r = parseHTML(html, BASE);
		expect(r.twitterCreator).toBe("@johndoe");
	});
});

describe("audio-lang.html — og:audio and lang", () => {
	const result = parseHTML(loadFixture("audio-lang.html"), BASE);

	it("extracts og:audio", () => {
		expect(result.audio).toBe("https://example.com/podcast/ep42.mp3");
	});

	it("extracts lang from html element", () => {
		expect(result.lang).toBe("de");
	});
});

describe("lang fallback chain", () => {
	it("prefers html lang over content-language", () => {
		const html = `<html lang="fr"><head>
			<meta http-equiv="content-language" content="en">
		</head></html>`;
		const r = parseHTML(html, BASE);
		expect(r.lang).toBe("fr");
	});

	it("falls back to content-language meta tag", () => {
		const html = `<html><head>
			<meta http-equiv="content-language" content="ja">
		</head></html>`;
		const r = parseHTML(html, BASE);
		expect(r.lang).toBe("ja");
	});

	it("falls back to locale prefix when no lang or content-language", () => {
		const html = `<html><head>
			<meta property="og:locale" content="pt_BR">
		</head></html>`;
		const r = parseHTML(html, BASE);
		expect(r.lang).toBe("pt");
	});

	it("returns null when no lang info is available", () => {
		const html = "<html><head><title>No lang</title></head></html>";
		const r = parseHTML(html, BASE);
		expect(r.lang).toBeNull();
	});
});

describe("audio edge cases", () => {
	it("returns null when no og:audio exists", () => {
		const r = parseHTML(loadFixture("og-standard.html"), BASE);
		expect(r.audio).toBeNull();
	});

	it("extracts og:audio:secure_url", () => {
		const html = `<html><head>
			<meta property="og:audio:secure_url" content="https://example.com/audio.mp3">
		</head></html>`;
		const r = parseHTML(html, BASE);
		expect(r.audio).toBe("https://example.com/audio.mp3");
	});
});

describe("head scope with inert containers", () => {
	const pixel = `<noscript><img height="1" width="1" style="display:none" src="https://www.facebook.com/tr?id=1&ev=PageView&noscript=1"/></noscript>`;
	const sprite = `<svg xmlns="http://www.w3.org/2000/svg" style="display:none"><symbol id="i"><path d="M0 0h1"/></symbol><use href="#i"/></svg>`;

	it.each([
		["noscript pixel", pixel],
		["inline svg sprite", sprite],
	])("keeps reading head metadata after a %s", (_label, inert) => {
		const html = `<html><head><title>Doc</title>${inert}<meta property="og:title" content="After inert"><meta property="og:image" content="/after.jpg"></head><body><p>x</p></body></html>`;
		for (const includeBodyContent of [false, true]) {
			const r = parseHTML(html, BASE, { includeBodyContent });
			expect(r.title).toBe("After inert");
			expect(r.image).toBe("https://example.com/after.jpg");
		}
	});

	it("does not read metadata hidden inside head noscript", () => {
		const html = `<head><noscript><meta property="og:title" content="Noscript"></noscript><title>Real</title></head>`;
		expect(parseHTML(html, BASE).title).toBe("Real");
	});

	it("does not take a body image from a head noscript pixel", () => {
		const html = `<head>${pixel}</head><body><img src="/hero.jpg"></body>`;
		const r = parseHTML(html, BASE, { includeBodyContent: true });
		expect(r.image).toBe("https://example.com/hero.jpg");
	});
});

describe("title and JSON-LD precedence", () => {
	it("prefers <title> over a site-wide Organization JSON-LD name", () => {
		const html = `<head><script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"Acme Inc","logo":"https://acme.test/logo.png"}</script><title>Pricing | Acme</title></head>`;
		expect(parseHTML(html, BASE).title).toBe("Pricing | Acme");
	});

	it("uses the article entity headline when there is no title tag", () => {
		const html = `<head><script type="application/ld+json">{"@graph":[{"@type":"WebSite","name":"Acme"},{"@type":"Organization","name":"Acme Inc"},{"@type":"NewsArticle","headline":"Real story","description":"About it"}]}</script></head>`;
		const r = parseHTML(html, BASE);
		expect(r.title).toBe("Real story");
		expect(r.description).toBe("About it");
	});

	it("takes JSON-LD fields from one entity instead of mixing entities", () => {
		const html = `<head><script type="application/ld+json">[{"@type":"Article","headline":"Story","author":{"@type":"Person","name":"Ann"}},{"@type":"Product","name":"Widget","description":"Widget description","image":"https://cdn.test/widget.jpg","datePublished":"2020-01-01"}]</script></head>`;
		const r = parseHTML(html, BASE);
		expect(r.title).toBe("Story");
		expect(r.author).toBe("Ann");
		expect(r.description).toBeNull();
		expect(r.image).toBeNull();
		expect(r.publishedDate).toBeNull();
	});

	it("resolves @id references inside a JSON-LD @graph", () => {
		const html = `<head><script type="application/ld+json">{"@graph":[{"@type":"Article","headline":"Yoast story","author":{"@id":"#ann"},"image":{"@id":"#img"},"publisher":{"@id":"#org"}},{"@type":"Person","@id":"#ann","name":"Ann"},{"@type":"ImageObject","@id":"#img","url":"https://cdn.test/a.jpg"},{"@type":"Organization","@id":"#org","name":"Acme News"}]}</script></head>`;
		const r = parseHTML(html, BASE);
		expect(r.title).toBe("Yoast story");
		expect(r.author).toBe("Ann");
		expect(r.image).toBe("https://cdn.test/a.jpg");
		expect(r.siteName).toBe("Acme News");
	});

	it("falls back to the WebPage description when the Article has none (Yoast)", () => {
		const html = `<head><script type="application/ld+json">{"@graph":[{"@type":"Article","headline":"Story","author":{"@id":"#ann"}},{"@type":"WebPage","name":"Story - Site","description":"WP desc"},{"@type":"Person","@id":"#ann","name":"Ann"}]}</script></head>`;
		const r = parseHTML(html, BASE);
		expect(r.title).toBe("Story");
		expect(r.description).toBe("WP desc");
		expect(r.author).toBe("Ann");
	});

	it("prefers a typed @graph entity over an untyped wrapper with a name", () => {
		const html = `<head><script type="application/ld+json">{"@context":"https://schema.org","name":"Ctx","@graph":[{"@type":"NewsArticle","headline":"News headline"}]}</script></head>`;
		const r = parseHTML(html, BASE);
		expect(r.title).toBe("News headline");
	});

	it("uses the JSON-LD WebSite name as a site name fallback", () => {
		const html = `<head><script type="application/ld+json">{"@type":"WebSite","name":"Acme Docs"}</script><title>Intro</title></head>`;
		const r = parseHTML(html, BASE);
		expect(r.title).toBe("Intro");
		expect(r.siteName).toBe("Acme Docs");
	});
});

describe("text normalization", () => {
	it("skips a whitespace-only og:title and falls back to <title>", () => {
		const html = `<head><meta property="og:title" content="   \n\t "><title>  Real   title \n</title></head>`;
		expect(parseHTML(html, BASE).title).toBe("Real title");
	});

	it("collapses whitespace in text fields", () => {
		const html = `<head><meta property="og:description" content="  line one\n\n   line two  "><meta property="og:site_name" content=" Acme\tNews "><meta name="author" content="  Ann   Lee "></head>`;
		const r = parseHTML(html, BASE);
		expect(r.description).toBe("line one line two");
		expect(r.siteName).toBe("Acme News");
		expect(r.author).toBe("Ann Lee");
	});

	it("lets a later non-empty value win over an earlier empty duplicate", () => {
		const html = `<head><meta property="og:title" content=" "><meta property="og:title" content="Second"></head>`;
		expect(parseHTML(html, BASE).title).toBe("Second");
	});
});

describe("parseHTML base URL", () => {
	it.each(["not a url", "", "ftp://example.com/x", "javascript:alert(1)"])(
		"throws INVALID_URL for base %j instead of inventing example.com data",
		(base) => {
			try {
				parseHTML("<title>x</title>", base);
				expect.unreachable();
			} catch (err) {
				expect(err).toBeInstanceOf(LinkpeekError);
				expect((err as LinkpeekError).code).toBe("INVALID_URL");
			}
		},
	);
});

describe("first-wins link relations", () => {
	it("keeps the first rel=canonical and image_src like other fields", () => {
		const html = `<head><link rel="canonical" href="/first"><link rel="canonical" href="/second"><link rel="image_src" href="/one.jpg"><link rel="image_src" href="/two.jpg"></head>`;
		const r = parseHTML(html, BASE);
		expect(r.canonicalUrl).toBe("https://example.com/first");
		expect(r.image).toBe("https://example.com/one.jpg");
	});
});

describe("favicon selection", () => {
	it("prefers a scalable SVG icon over a small declared ICO", () => {
		const html = `<head><link rel="icon" href="/favicon.ico" sizes="32x32"><link rel="icon" href="/icon.svg" type="image/svg+xml" sizes="any"></head>`;
		expect(parseHTML(html, BASE).favicon).toBe("https://example.com/icon.svg");
	});
});

describe("meta refresh forms", () => {
	it("reads a long run of whitespace in linear time", () => {
		const page = (content: string) =>
			`<head><meta http-equiv="refresh" content="${content}"></head>`;
		const gap = " ".repeat(100_000);
		const start = performance.now();
		expect(extractMetaRefreshUrl(page(`0${gap}`), BASE)).toBeNull();
		expect(extractMetaRefreshUrl(page(`0;${gap}`), BASE)).toBeNull();
		expect(extractMetaRefreshUrl(page(`0;url${gap}=${gap}`), BASE)).toBe(
			"https://example.com/url",
		);
		expect(
			extractMetaRefreshUrl(page(`0${gap};${gap}url${gap}=${gap}/x`), BASE),
		).toBe("https://example.com/x");
		expect(performance.now() - start).toBeLessThan(2000);
	});

	it("accepts a refresh URL without the url= prefix", () => {
		const html = `<head><meta http-equiv="refresh" content="0; https://example.com/next"></head>`;
		expect(extractMetaRefreshUrl(html, BASE)).toBe("https://example.com/next");
	});

	it("accepts a quoted refresh URL without the url= prefix", () => {
		const html = `<head><meta http-equiv="refresh" content="0;'/next'"></head>`;
		expect(extractMetaRefreshUrl(html, BASE)).toBe("https://example.com/next");
	});
});
