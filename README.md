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

Paste a link into Slack and you get a card with a title, a description and an image. linkpeek builds those link previews for your own app. Give it a URL, and it reads the page's Open Graph, Twitter Card and JSON-LD tags and returns one typed object.

- **Fast.** The tags sit in `<head>`, so it stops reading there and never downloads most of a large page.
- **Safe.** It refuses private and internal addresses, on every redirect.
- **Small.** One package, no dependencies. Runs on Node.js, Bun, Deno and Cloudflare Workers.

It also [checks links](#check-the-links-a-model-writes): give it an AI answer or your docs, and it tells you which URLs work.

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

A field the page doesn't have is `null`. You need Node.js 22.12 or newer. On Deno, run `deno add jsr:@thegruber/linkpeek`.

<p align="center"><a href="https://linkpeek.js.org/"><img src="https://raw.githubusercontent.com/thegruber/linkpeek/main/assets/brand/readme-hero.png" alt="Calling preview(url) in TypeScript returns a typed result and a link preview card; measured 4.9 times faster than the next package on a 500 kB page, a 5.1 times smaller install, no runtime dependencies, and a normal read limit of 30 kB (speed measured 8 December 2026, install size 24 December 2026)." width="800"></a></p>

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

There are guides for [Express](https://linkpeek.js.org/integrations/node-express/), [Cloudflare Workers](https://linkpeek.js.org/integrations/cloudflare-workers/), [AI agent tools](https://linkpeek.js.org/integrations/ai-agents/) and a [React card](https://linkpeek.js.org/integrations/react/), and more code in [examples](https://github.com/thegruber/linkpeek/tree/main/examples). If you already have the HTML, `parseHTML(html, baseUrl)` returns the same object without a request.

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

`checkLinksStream()` does the same for a live token stream. The [AI agents guide](https://linkpeek.js.org/integrations/ai-agents/) shows both with the Vercel AI SDK, Anthropic, OpenAI and MCP.

## From the command line

```bash
npx linkpeek https://github.com/thegruber/linkpeek   # preview metadata as JSON
npx linkpeek check README.md docs/*.md                # check every link in your docs
```

`check` exits with 1 when a link is dead, a soft 404 or blocked, so you can run it in CI. A 403, 429, 5xx or timeout doesn't fail the build. The [quick start](https://linkpeek.js.org/quick-start/#cli) explains the flags, and `npx linkpeek --help` lists them.

## Options

The default reads only the `<head>` and stops after 30 kB. If no title came by then, it reads on, up to 1 MB: YouTube, for example, sends browsers 830 kB of scripts first. Set `maxBytes` for a hard limit.

Some pages keep their JSON-LD or their only image in the body, or send you through a `<meta refresh>` first. `presets.quality` handles those and reads up to 200 kB:

```typescript
import { preview, presets } from "linkpeek";

await preview(url, { timeout: 3000 });
await preview(url, presets.quality);
```

The [API reference](https://linkpeek.js.org/api/) lists every option and all result fields.

## Errors

A 404 or 500 page that returns HTML doesn't throw. You get whatever metadata it had plus its `statusCode`, so check that before you cache or show it:

```typescript
const result = await preview(url);
if (result.challenged || result.statusCode >= 400) {
  // show a plain link instead, don't cache
}
```

Everything else throws a `LinkpeekError`. Its `code` tells you why, for example `TIMEOUT`, `PRIVATE_NETWORK_BLOCKED` or `FETCH_FAILED` ([all codes](https://linkpeek.js.org/api/#errors)):

```typescript
import { LinkpeekError, preview } from "linkpeek";

try {
  await preview(url);
} catch (err) {
  if (err instanceof LinkpeekError) console.log(err.code);
}
```

## Security

A preview endpoint fetches whatever URL a user sends it. Without checks, someone can point it at `http://169.254.169.254/` and read your cloud credentials. That attack is called server-side request forgery (SSRF), so linkpeek checks the URL and every redirect before it follows them. It refuses:
- private, loopback, link-local and cloud-metadata IPs, in any spelling (`127.1`, `0x7f000001` and IPv6 forms included);
- internal names like `localhost`, `*.internal` and `*.local`;
- URLs with credentials in them, and credential headers you might pass by mistake.

On Node.js, linkpeek also resolves each hostname itself and connects only to the address it checked, which stops DNS rebinding. On other runtimes the platform resolves hostnames.

Because of that, a proxy or mock on the global `fetch` has no effect on Node.js. Pass it with `preview(url, { fetch })`; the DNS check is then off.

If strangers can send you URLs, also block outbound traffic to your internal network, and treat everything a page returns as untrusted text. The [security page](https://linkpeek.js.org/security/) has the details and a production checklist.

## How it compares

Six link preview packages, the same pages, a local server, so only library time counts:

| Package | 500 kB page | Small pages (0.6–2.3 kB) | Clean install |
| --- | ---: | ---: | ---: |
| **linkpeek** | **1.56 ms** | 0.78 ms | **0.6 MB, 1 package** |
| unfurl.js 6.4.0 | 7.64 ms | 0.52 ms | 3.2 MB, 16 packages |
| link-preview-js 6.0.1 | 32.8 ms | 1.09 ms | 8.0 MB, 18 packages |
| url-metadata 6.3.1 | 34.2 ms | 1.76 ms | 10.5 MB, 30 packages |
| metascraper 5.59.3 (+7 rules) | 60.8 ms | 1.51 ms | 82.0 MB, 126 packages |
| open-graph-scraper 6.14.0 | 241 ms | 1.24 ms | 13.8 MB, 28 packages |

Speed was measured on 8 December 2026 with linkpeek 3.6, linkpeek's install size on 24 December with 4.1. On small pages unfurl.js is about a quarter of a millisecond faster. The [benchmarks](https://linkpeek.js.org/benchmarks/) have the method, and the [comparison notes](https://github.com/thegruber/linkpeek/blob/main/docs/comparison.md) every run and the commands to repeat it.

Pick something else if you need article text (metascraper), the first URL out of a chat message (link-preview-js), or oEmbed responses fetched for you (unfurl.js). Switching? There are guides for [link-preview-js](https://linkpeek.js.org/guides/link-preview-js-alternative/), [open-graph-scraper](https://linkpeek.js.org/guides/open-graph-scraper-alternative/), [unfurl.js](https://linkpeek.js.org/guides/unfurl-js-alternative/), [url-metadata](https://linkpeek.js.org/guides/url-metadata-alternative/) and [metascraper](https://linkpeek.js.org/guides/metascraper-alternative/).

## Used by

[NodeBB 4.17.0](https://github.com/NodeBB/NodeBB/blob/v4.17.0/install/package.json) includes linkpeek through its [link preview plugin](https://github.com/NodeBB/nodebb-plugin-link-preview/blob/v2.3.1/package.json). [Wechaty](https://github.com/wechaty/wechaty/blob/65e67c8d129b247c7ca66dd9ae99cf9c7b40be16/packages/wechaty/package.json) and [Astro Koharu](https://github.com/cosZone/astro-koharu/blob/e91d3859f72d18a47a149507f00b77b4c2b7ad72/package.json) list it directly in their source trees.

[See who maintains linkpeek and how to verify an npm release](https://linkpeek.js.org/trust/).

## Common questions

**A site returns 403 or no metadata.** Some sites block requests from servers, and linkpeek doesn't get around bot checks. When Cloudflare, AWS WAF or Vercel asks for one, `result.challenged` is `true` and the metadata is `null`. Cache what works and fall back to the hostname. [Troubleshooting](https://linkpeek.js.org/guides/troubleshooting/) has more.

**`title` is `null` on a single-page app.** That page sets its tags with JavaScript, and linkpeek doesn't run a browser. Try `presets.quality`; past that you need a headless browser.

**How do I upgrade from 2.x or 3.x?** Most apps only need the new version. The [upgrade guide](https://linkpeek.js.org/guides/upgrade/) lists what changes for proxies, test mocks, internal hosts and types.

**Can my coding agent learn linkpeek?** Yes, install the [agent skill](https://github.com/thegruber/linkpeek/blob/main/skills/linkpeek/SKILL.md) with `npx skills add thegruber/linkpeek --skill linkpeek`.

## Contributing

Questions and ideas go in [Discussions](https://github.com/thegruber/linkpeek/discussions), and bugs or wrong metadata in [issues](https://github.com/thegruber/linkpeek/issues/new/choose). Please report security problems privately through a [security advisory](https://github.com/thegruber/linkpeek/security/advisories/new). Read [CONTRIBUTING.md](https://github.com/thegruber/linkpeek/blob/main/CONTRIBUTING.md) before opening a PR. If linkpeek saved you some time, a [star](https://github.com/thegruber/linkpeek) helps other people find it.

## License

MIT © Adrian Gruber
