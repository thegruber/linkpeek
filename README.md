<p align="center">
  <a href="https://linkpeek.js.org/"><img src="https://raw.githubusercontent.com/thegruber/linkpeek/main/assets/brand/mark-256.png" width="88" height="88" alt=""></a>
</p>

<h1 align="center">linkpeek</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/linkpeek"><img src="https://img.shields.io/npm/v/linkpeek" alt="npm version"></a>
  <a href="https://www.npmjs.com/package/linkpeek"><img src="https://img.shields.io/npm/dw/linkpeek" alt="npm downloads"></a>
  <a href="https://github.com/thegruber/linkpeek/actions/workflows/ci.yml"><img src="https://github.com/thegruber/linkpeek/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://packagephobia.com/result?p=linkpeek"><img src="https://img.shields.io/npm/unpacked-size/linkpeek" alt="unpacked size"></a>
</p>


<p align="center"><a href="https://linkpeek.js.org/">Website</a> · <a href="https://linkpeek.js.org/quick-start/">Quick start</a> · <a href="https://linkpeek.js.org/api/">API</a> · <a href="https://linkpeek.js.org/benchmarks/">Benchmarks</a> · <a href="https://linkpeek.js.org/trust/">Trust &amp; maintenance</a> · <a href="https://github.com/thegruber/linkpeek/tree/main/examples">Examples</a> · <a href="https://github.com/thegruber/linkpeek/blob/main/CHANGELOG.md">Changelog</a></p>

Paste a link into Slack and you get a card with a title, a description and an image. linkpeek is a TypeScript library for building those link previews (unfurling, in Slack's words). Give it a URL and it fetches the page, reads the Open Graph, Twitter Card and JSON-LD tags, and hands you one typed object. It works in Node.js, Bun, Deno and Cloudflare Workers.

It also [checks links](#check-the-links-a-model-writes): give it an AI answer or your docs, and it tells you which URLs exist, which don't, and which it refused to fetch.

Most pages keep all of that in `<head>`, so linkpeek stops reading there and drops the rest of the download. That's why it's fast on big pages. It has no dependencies either: the one parser it needs is bundled, so `npm install` adds a single package.

```bash
npm install linkpeek
```

```typescript
import { preview } from "linkpeek";

const result = await preview("https://github.com");

result.title;        // "GitHub · Change is constant. GitHub keeps you ahead. · GitHub"
result.description;  // "Join the world's most widely adopted…"
result.image;        // "https://images.ctfassets.net/8aevphvgewt8/…/OG_image.jpg"
result.siteName;     // "GitHub"
result.favicon;      // "https://github.githubassets.com/favicons/favicon.svg"
```

Needs Node.js 22.12 or newer. On Deno: `deno add jsr:@thegruber/linkpeek` ([JSR](https://jsr.io/@thegruber/linkpeek)) or `import { preview } from "npm:linkpeek"`. CI runs Node 22, 24 and 26, Bun and Deno.

<p align="center"><a href="https://linkpeek.js.org/"><img src="https://raw.githubusercontent.com/thegruber/linkpeek/main/assets/brand/readme-hero.png" alt="Calling preview(url) in TypeScript returns a typed result and a link preview card; measured 4.9 times faster than the next package on a 500 kB page, a 5.1 times smaller install, no runtime dependencies, and at most 30 kB kept by default (speed measured 8 December 2026, install size 24 December 2026)." width="800"></a></p>

## Used by

[NodeBB 4.17.0](https://github.com/NodeBB/NodeBB/blob/v4.17.0/install/package.json) includes linkpeek through its [link preview plugin](https://github.com/NodeBB/nodebb-plugin-link-preview/blob/v2.3.1/package.json). [Wechaty](https://github.com/wechaty/wechaty/blob/65e67c8d129b247c7ca66dd9ae99cf9c7b40be16/packages/wechaty/package.json) and [Astro Koharu](https://github.com/cosZone/astro-koharu/blob/e91d3859f72d18a47a149507f00b77b4c2b7ad72/package.json) list it directly in their source trees.

[See who maintains linkpeek and how to verify an npm release](https://linkpeek.js.org/trust/).

## How it compares

I measured linkpeek against the five other link preview and Open Graph packages on npm, with the same pages served from a local server, so only library time counts (8 December 2026, Linux x64, Node.js 24.22, median of three runs):

| Package | 500 kB page | Small pages (0.6–2.3 kB) | Clean install |
| --- | ---: | ---: | ---: |
| **linkpeek** | **1.56 ms** | 0.78 ms | **0.6 MB, 1 package** |
| unfurl.js 6.4.0 | 7.64 ms | 0.52 ms | 3.2 MB, 16 packages |
| link-preview-js 6.0.1 | 32.8 ms | 1.09 ms | 8.0 MB, 18 packages |
| url-metadata 6.3.1 | 34.2 ms | 1.76 ms | 10.5 MB, 30 packages |
| metascraper 5.59.3 (+7 rules) | 60.8 ms | 1.51 ms | 82.0 MB, 126 packages |
| open-graph-scraper 6.14.0 | 241 ms | 1.24 ms | 13.8 MB, 28 packages |

On small pages unfurl.js wins by about a quarter of a millisecond. This run measured linkpeek 3.6, which used the standard `fetch`, while unfurl.js goes through Node's `http` module, which costs less per request. Of the packages measured on `fetch`, linkpeek was fastest on every page. Since 4.0 linkpeek uses Node's `http` module on Node.js too; I haven't repeated the comparison yet. The install size is from 4.1, measured on 24 December 2026; 3.6 took 2.2 MB and 8 packages. The [benchmark page](https://linkpeek.js.org/benchmarks/) has the charts and method, and the [comparison notes](https://github.com/thegruber/linkpeek/blob/main/docs/comparison.md) have every dated run and the commands to reproduce them.

Pick something else if you need article text (metascraper), parsing the first URL out of a chat message (link-preview-js), or oEmbed responses fetched for you (unfurl.js). linkpeek finds the oEmbed endpoint but leaves the fetch to you. Migration notes: [link-preview-js](https://linkpeek.js.org/guides/link-preview-js-alternative/) · [open-graph-scraper](https://linkpeek.js.org/guides/open-graph-scraper-alternative/) · [unfurl.js](https://linkpeek.js.org/guides/unfurl-js-alternative/) · [url-metadata](https://linkpeek.js.org/guides/url-metadata-alternative/) · [metascraper](https://linkpeek.js.org/guides/metascraper-alternative/).

## Use it on a server

Browsers won't let a page read other sites (CORS), so link previews are always built server-side. Slack and Discord do it the same way. Put `preview()` behind a route and send the card data to your frontend:

```typescript
// app/api/preview/route.ts (Next.js App Router)
import { preview } from "linkpeek";
import { type NextRequest, NextResponse } from "next/server";

export async function GET(req: NextRequest) {
  const url = req.nextUrl.searchParams.get("url");
  if (!url) return NextResponse.json({ error: "Missing url" }, { status: 400 });

  try {
    return NextResponse.json(await preview(url));
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Preview failed" },
      { status: 422 },
    );
  }
}
```

The same thing for [Express](https://linkpeek.js.org/integrations/node-express/), [Cloudflare Workers](https://linkpeek.js.org/integrations/cloudflare-workers/), [Bun and Supabase Edge Functions](https://github.com/thegruber/linkpeek/tree/main/examples), plus a [React card component](https://linkpeek.js.org/integrations/react/). There's also a guide on [getting the og:image from a URL](https://linkpeek.js.org/guides/get-og-image-from-url/), and one on [using it in AI agent tools](https://linkpeek.js.org/integrations/ai-agents/). `parseHTML()` makes no requests, so it also works in the browser when you already have the HTML.

Using a coding agent? Paste the [agent task](https://linkpeek.js.org/prompt.md) into Claude Code, Cursor, Codex or Copilot and it adds the endpoint and the card for you.

## Check the links a model writes

Language models invent URLs, and a prompt injection can hide a secret in a link's query string. `checkLinks()` takes the answer and the URLs your app actually retrieved, and gives you one verdict per link:

```typescript
import { checkLinks, rewriteLinks } from "linkpeek/links";

const { links } = await checkLinks(answer, {
  sources: retrievedUrls, // these come back as "cited" without a request
});

for (const link of links) {
  console.log(link.status, link.url);
}

// Turn the bad ones into plain text before you render the answer
const cleaned = rewriteLinks(answer, links, {
  statuses: ["dead", "soft-404", "blocked"],
});
```

| Status | Meaning |
| --- | --- |
| `cited` | It is in your sources |
| `reachable` | Fetched, and nothing says the page is missing |
| `soft-404` | The server answers, but the title says not found or it redirects to the homepage |
| `dead` | 404, 410, or the host does not exist |
| `blocked` | Refused: a private address, an invalid URL, or a URL shaped like a leaked secret |
| `unverifiable` | 403, 429, 5xx, a timeout, or a page one request can't confirm. Not called dead |

`rewriteLinks()` only removes `dead` and `soft-404` links unless you pass `statuses`. Add `blocked` when the answer may contain secrets: linkpeek didn't open the link, but a reader could click it, and a Markdown image loads by itself.

`checkLinksStream()` does the same for a live token stream and doesn't hold it up. `checkArchive: true` asks the Internet Archive whether a missing page ever existed, and `checkDomainAge: true` flags domains registered less than 90 days ago. Both are off by default because they send data to those services. The [AI agents guide](https://linkpeek.js.org/integrations/ai-agents/) shows link tools for the Vercel AI SDK, Anthropic, OpenAI and MCP.

## From the command line

```bash
npx linkpeek https://github.com/thegruber/linkpeek   # preview metadata as JSON
npx linkpeek check README.md docs/*.md                # check every link in your docs
```

`check` lists each link as `cited`, `reachable`, `soft-404`, `dead`, `unverifiable` or `blocked`, and exits with 1 when one is dead, a soft 404, or blocked: a private address, an invalid URL or suspected exfiltration. A 403, 429, 5xx or timeout counts as `unverifiable`, so a bot wall doesn't fail your build. Pipe text in instead of a file to check what a model just wrote. `--sources urls.txt` marks the URLs you actually retrieved as `cited` without fetching them, `--archive` asks the Internet Archive whether a missing page ever existed, `--domain-age` flags domains registered less than 90 days ago (both send data to those services), `--json` prints machine-readable output, and private addresses stay blocked unless you pass `--allow-private-ips` (for `localhost:3000` during development). In GitHub Actions:

```yaml
- run: npx --yes linkpeek check README.md docs/*.md
```

## Fast or thorough

The default reads at most 30 kB and stops at `</head>`. Some pages put their JSON-LD or their only image in the body, or send you through a `<meta refresh>` first. `presets.quality` handles those, at the cost of reading up to 200 kB:

```typescript
import { preview, presets } from "linkpeek";

await preview(url);                                       // fast: 30 kB, head only
await preview(url, presets.quality);                      // 200 kB, body fallbacks, meta refresh
await preview(url, { ...presets.quality, timeout: 3000 }); // presets are plain objects
```

## Errors

A 404 or 500 page that returns HTML doesn't throw. You get whatever metadata it had plus its `statusCode`, so check that before you cache or show it:

```typescript
const result = await preview(url);
if (result.statusCode >= 400) {
  // show a plain link instead, don't cache
}
```

Everything else throws a `LinkpeekError` with a `code` you can switch on:

```typescript
import { LinkpeekError, preview } from "linkpeek";

try {
  await preview(url);
} catch (err) {
  if (err instanceof LinkpeekError) {
    switch (err.code) {
      case "INVALID_URL":              // unparseable, or has user:password@
      case "UNSUPPORTED_PROTOCOL":     // not http or https
      case "PRIVATE_NETWORK_BLOCKED":  // points at a private or internal address
      case "SENSITIVE_HEADER":         // you passed a credential header
      case "TOO_MANY_REDIRECTS":
      case "TIMEOUT":                  // the whole call took too long
      case "FETCH_FAILED":             // network, DNS or resolveHost failure; see err.cause if set
      case "INVALID_OPTIONS":
        break;
    }
  }
  // If you abort with your own `signal`, your abort reason is rethrown unchanged.
}
```

A URL that points straight at an image, video or audio file comes back as `image`, `video` (with `videoType`) or `audio`, with `mediaType` set to match.

## Security

A preview endpoint fetches whatever URL a user sends it. Without checks, someone can point it at `http://169.254.169.254/` and read your cloud credentials. That attack is called server-side request forgery (SSRF), so linkpeek checks the URL and every redirect before it follows them. It refuses:
- private, loopback, link-local and cloud-metadata IPs, in any spelling (`127.1`, `0x7f000001` and IPv6 forms included);
- internal names like `localhost`, `*.internal` and `*.local`;
- URLs with credentials in them, and credential headers you might pass by mistake.

On Node.js, linkpeek also resolves the hostname of every hop, refuses private answers and connects only to the address it checked. That closes the DNS-rebinding window with no extra dependencies. `linkpeek` and `linkpeek/links` both do this since 4.0. On 3.x, upgrade or import from `linkpeek/node`. On other runtimes the platform resolves hostnames.

Because of that, a proxy or mock set on the global `fetch` has no effect on Node.js. Pass it yourself with `preview(url, { fetch })`; the platform then resolves the hostname, without the DNS check.

For custom DNS resolvers or tests, `createPinnedFetch()` from `linkpeek/node` returns the underlying pinned `fetch` function (`preview(url, { fetch: createPinnedFetch() })`). If you bring your own `fetch` or are on a runtime without `node:http`, you can also pass `resolveHost` to check each hop's DNS answers (narrowing rebinding, though `fetch` still resolves the name again):

```typescript
import { lookup } from "node:dns/promises";

await preview(url, {
  resolveHost: async (host) =>
    (await lookup(host, { all: true })).map((entry) => entry.address),
});
```

If you preview URLs from untrusted users, also block outbound traffic to internal networks at the network level. The [security page](https://linkpeek.js.org/security/) covers the details and a production checklist. Treat everything a page returns as untrusted text.

## API

### `preview(url, options?)`

Fetches the URL and returns `Promise<PreviewResult>`.

#### Options

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `timeout` | `number` | `8000` | Deadline in milliseconds for the whole call (redirects, body read and any meta-refresh hop), from 0 to 2,147,483,647. Throws `LinkpeekError` code `TIMEOUT` when elapsed; invalid values throw `INVALID_OPTIONS` |
| `maxBytes` | `number` | `30_000` | Maximum decoded response-body bytes to retain. `result.truncated` reports when the limit cut the head (or the document, with `includeBodyContent`) |
| `userAgent` | `string` | `"Twitterbot/1.0"` | User-Agent sent with requests |
| `followRedirects` | `boolean` | `true` | Follow HTTP redirects after validating each target |
| `maxRedirects` | `number` | `10` | Maximum redirects per call, HTTP and meta refresh combined. Must be a non-negative integer; invalid values throw `INVALID_OPTIONS` |
| `headers` | `Record<string, string>` | `{}` | Extra non-sensitive request headers. Common credential-bearing headers are rejected; custom headers are not forwarded on cross-origin redirects |
| `allowPrivateIPs` | `boolean` | `false` | Allow private/internal IP targets |
| `resolveHost` | `(hostname) => Promise<string[]>` | none | Opt-in DNS check on the first request and every redirect hop; any private answer throws `PRIVATE_NETWORK_BLOCKED`, a lookup error or empty answer throws `FETCH_FAILED` (a `LinkpeekError`, resolver error in `cause`) |
| `signal` | `AbortSignal` | none | Cancel the request from the caller side |
| `fetch` | `typeof fetch` | DNS-pinned on Node.js, `globalThis.fetch` elsewhere | Custom fetch implementation. It must honor manual redirects and the supplied abort signal; a `response.url` it reports is validated too |
| `followMetaRefresh` | `boolean` | `false` | Follow one `<head>` `<meta http-equiv="refresh">` redirect with a delay of 10s or less |
| `includeBodyContent` | `boolean` | `false` | Continue scanning `<body>` for JSON-LD and image fallbacks |

#### Result fields

| Field | Type | Description |
| --- | --- | --- |
| `url` | `string` | Final fetched URL; `parseHTML()` returns the canonical URL |
| `statusCode` | `number` | HTTP status code. `parseHTML()` returns `0` |
| `title` | `string \| null` | `og:title` -> `twitter:title` -> Dublin Core -> `<title>` -> JSON-LD headline/name of the page's main entity |
| `description` | `string \| null` | `og:description` -> `twitter:description` -> `meta[name=description]` -> JSON-LD -> Dublin Core |
| `image` | `string \| null` | Preview image URL |
| `imageSource` | `ImageSource \| null` | Where `image` was found: `"og"`, `"twitter"`, `"json-ld"`, `"link"` (`rel=image_src`), `"microdata"`, `"body"` (first body `<img>`) or `"response"` (the URL is an image) |
| `imageAlt` | `string \| null` | Image alt text |
| `imageWidth` | `number \| null` | `og:image:width`, or the body `<img>` `width` when that image is used |
| `imageHeight` | `number \| null` | `og:image:height`, or the body `<img>` `height` when that image is used |
| `siteName` | `string` | `og:site_name` -> JSON-LD publisher -> JSON-LD `WebSite` name -> hostname |
| `favicon` | `string \| null` | Declared favicon, or the origin’s `/favicon.ico` as a fallback guess |
| `mediaType` | `string` | `og:type`, defaults to `"website"` |
| `canonicalUrl` | `string` | Canonical URL, `og:url`, or fetched URL |
| `author` | `string \| null` | JSON-LD author, author meta, or Dublin Core creator |
| `locale` | `string \| null` | `og:locale` |
| `lang` | `string \| null` | HTML language, content-language, or locale prefix |
| `publishedDate` | `string \| null` | Article, JSON-LD, or Dublin Core date |
| `keywords` | `string[] \| null` | `meta[name=keywords]` |
| `video` | `string \| null` | Safe `og:video` URL |
| `videoType` | `string \| null` | `og:video:type` MIME type, or the content type of a direct video URL; `null` without a video |
| `audio` | `string \| null` | Safe `og:audio` URL |
| `twitterCard` | `string \| null` | Twitter card type |
| `twitterSite` | `string \| null` | Twitter site handle |
| `twitterCreator` | `string \| null` | Twitter creator handle |
| `twitterPlayer` | `string \| null` | `twitter:player` embed URL (an iframe page), http(s) only |
| `twitterPlayerStream` | `string \| null` | `twitter:player:stream` raw media URL, http(s) only |
| `themeColor` | `string \| null` | Theme color |
| `oEmbedUrl` | `string \| null` | Discovered oEmbed endpoint URL. Not fetched |
| `markdownUrl` | `string \| null` | Discovered Markdown alternate URL from `<link rel="alternate" type="text/markdown">` or an HTTP `Link` response header. Not fetched |
| `truncated` | `boolean` | `maxBytes` cut the response before the end of `<head>` (or the document, with `includeBodyContent`). Also `true` when the body is exactly `maxBytes` long and its end had not arrived yet. `parseHTML()` returns `false` |

Text fields are trimmed and blank values count as missing. JSON-LD fields come from the page's own entity (its article, product and so on), never from a site-wide `Organization` or `WebSite` block.

### `parseHTML(html, baseUrl, options?)`

The same extraction for HTML you already have, with no network request. `baseUrl` resolves relative links and must be an absolute `http(s)` URL, otherwise it throws `INVALID_URL`. Pass `{ includeBodyContent: true }` to keep reading past `<head>`.

```typescript
import { parseHTML } from "linkpeek";

parseHTML("<title>Hello</title>", "https://example.com").title; // "Hello"
```

### `linkpeek/links`

| Function | What it does |
| --- | --- |
| `checkLinks(input, options?)` | Checks every link in a string, or a list of URLs. Resolves to `{ links, summary }` |
| `checkLinksStream(stream, options?)` | Passes a text stream through unchanged and checks each URL as it completes. Returns `{ stream, result }` |
| `extractLinks(text)` | Lists the links in text, skipping code |
| `rewriteLinks(text, links, options?)` | Turns links back into plain text: `dead` and `soft-404` ones, or the `statuses` you pass |
| `sanitizeForAgent(result, options?)` | Cleans a `PreviewResult` before it goes into a model's context |

The [API reference](https://linkpeek.js.org/api/#links) lists the options, statuses and signals.

### `linkpeek/node`

You only need this for `createPinnedFetch()`, see [Security](#security). It also exports the same `preview`, `checkLinks` and `checkLinksStream`.

### `validateUrl(url, allowPrivateIPs?)` and `isPrivateHost(hostname)`

The checks `preview()` uses, exported so you can reject a URL before queueing a job. `validateUrl` throws a `LinkpeekError`, and `isPrivateHost` returns a boolean.

```typescript
import { validateUrl } from "linkpeek";

validateUrl("http://169.254.169.254/"); // throws PRIVATE_NETWORK_BLOCKED
```

## FAQ

**A site returns 403 or no metadata.** Some sites block server-side requests with bot checks or rate limits. linkpeek doesn't run browser challenges. Cache what works and fall back to the hostname. There's more in [troubleshooting](https://linkpeek.js.org/guides/troubleshooting/).

**`title` is `null` on a single-page app.** That page sets its tags with JavaScript, and linkpeek doesn't run a browser. `presets.quality` picks up JSON-LD that many SPAs ship in the body. Past that you need a headless browser.

**I got a card for a 404.** See [Errors](#errors): check `statusCode`.

**Using a coding agent?** linkpeek ships an [agent skill](https://github.com/thegruber/linkpeek/blob/main/skills/linkpeek/SKILL.md) that tells Claude Code, Codex, Cursor and others how to use `linkpeek` and `linkpeek/links`. Install it with `npx skills add thegruber/linkpeek --skill linkpeek`, or run `npx skills sync` in a project that already depends on linkpeek.

## Contributing

Questions and ideas go in [Discussions](https://github.com/thegruber/linkpeek/discussions), and bugs or wrong metadata in [issues](https://github.com/thegruber/linkpeek/issues/new/choose). Please report security problems privately through a [security advisory](https://github.com/thegruber/linkpeek/security/advisories/new). Read [CONTRIBUTING.md](https://github.com/thegruber/linkpeek/blob/main/CONTRIBUTING.md) before opening a PR. If linkpeek saved you some time, a [star](https://github.com/thegruber/linkpeek) helps other people find it.

## License

MIT © Adrian Gruber
