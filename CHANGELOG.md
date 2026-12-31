# Changelog

All notable changes to this project are documented here.

## 4.3.0 - 2026-12-31

### Added
- `challenged` result field: `true` when a bot check from Cloudflare, AWS WAF or Vercel answered instead of the site, recognized by its response header. `sanitizeForAgent()` passes it on. ([#157](https://github.com/thegruber/linkpeek/issues/157))
- `checkLinks()` and `checkLinksStream()` give such links the signal `bot-challenge`.

### Changed
- `preview()` no longer reports the title and other tags of a bot check as the page's own. For npmjs.com, for example, `title` is now `null` instead of "Just a moment...".
- A link behind an AWS WAF challenge, which can come with status 202, is `unverifiable` instead of `reachable`.

## 4.2.0 - 2026-12-25

### Added
- `imageType` result field: the `og:image:type` MIME type as the page states it (for example `image/png`), or the content type when the URL itself is an image.

### Changed
- If the head has no title within the default 30 kB, linkpeek now reads on until shortly after the title, up to 1 MB. Before, such pages gave neither title nor image: YouTube, for example, puts about 830 kB of scripts before the title when you set a browser user agent. Pages with an early title are read as before.
  - A `maxBytes` you set stays a hard limit, and so do both presets. To keep the old behavior, pass `maxBytes: 30_000` or `presets.fast`. `checkLinks()` keeps its limit of 30 kB per link.

### Security
- Parsing stops when a page has more than 2,000 open elements. Endlessly nested tags took time that grew with the square of the page size, about 0.4 seconds for a 200 kB page with `presets.quality` and several seconds with a larger `maxBytes`.

## 4.1.1 - 2026-12-25

### Changed
- The README is shorter. The full option and result tables are in the [API reference](https://linkpeek.js.org/api/).
- New npm description, so that a search for "url preview" finds linkpeek again.

## 4.1.0 - 2026-12-24

### Changed
- linkpeek has no runtime dependencies anymore. The parts of `htmlparser2` and `entities` it uses are bundled into both formats, so `npm install linkpeek` adds 1 package and 636 KiB instead of 8 packages and 2,288 KiB. Behavior and API are the same.
- Loading it is faster: on Node.js 24, importing the portable build took 3.7 ms instead of 19.1 ms, and the DNS-pinned Node.js build 27.8 ms instead of 40.3 ms (median of 31 fresh processes each).
- `npm audit` in your project can't see bundled code, so a fix for `htmlparser2` or `entities` now reaches you as a linkpeek release. The build fails on any published advisory for them. Their versions and licenses are in `dist/THIRD-PARTY-LICENSES.txt` and in the release's `linkpeek.cdx.json`.
- The JSR package is published as source and still loads `htmlparser2` from npm.
- Shorter npm description.

## 4.0.0 - 2026-12-24

### Security
- **Breaking on Node.js:** `import { preview } from "linkpeek"` and `checkLinks()` and `checkLinksStream()` from `linkpeek/links` now use the DNS-pinned connections of `linkpeek/node`. Before, only `linkpeek/node` refused a public hostname that points at a private address, such as a cloud metadata service. Other runtimes and the JSR package are unchanged.
  - Hostnames that resolve to a private address now throw `PRIVATE_NETWORK_BLOCKED`. If you preview internal pages on purpose, pass `allowPrivateIPs: true`.
  - `globalThis.fetch` is no longer used on Node.js, so a proxy, a global dispatcher or a test mock set on it has no effect. Pass it yourself to keep it: `preview(url, { fetch })`, or `checkLinks(text, { fetchImpl: fetch })`. The platform then resolves the hostname again, without the DNS check.

### Added
- `checkLinks()` and `checkLinksStream()` can tell an invented link from one that is just gone. With `checkArchive: true`, a missing page that once worked gets an `archiveUrl` from the Internet Archive, and one the archive never saw gets the signal `never-archived`.
- With `checkDomainAge: true`, each fetched link gets the `domain` on record and its registration date. Domains younger than 90 days get the signal `new-domain`.
- `linkpeek check --archive` and `--domain-age` do the same on the command line. Both lookups are off by default because they send data to other services, and neither changes a link's status or the exit code.

### Changed
- `rewriteLinks()` builds its output in one pass instead of copying the text for every replaced link. The result is the same.

## 3.9.0 - 2026-12-23

### Security
- `extractLinks()` took quadratic time on text with many unclosed brackets, parentheses, backticks or invalid URLs: 40,000 `[` in a row blocked the event loop for about 2 seconds. It now runs in linear time. `checkLinks()` with a text input, `checkLinksStream()`, `rewriteLinks()` and the command line use the same code.

### Changed
- A URL in angle brackets ends at a line break or another `<`, as in CommonMark. `<https://example.com/a<b>` is now read as the bare URL `https://example.com/a`.

## 3.8.1 - 2026-12-23

### Security
- Two regular expressions took quadratic time on a long run of whitespace, so a hostile page could block the event loop, past the `timeout`. Both now run in linear time and match the same input as before.
  - The meta refresh parser, used with `followMetaRefresh: true`, `presets.quality` and `npx linkpeek --quality`. A 200 kB page could block for tens of seconds.
  - The not-found title check in `checkLinks()` and `checkLinksStream()`. With the default `maxBytes` the delay was about 0.1 seconds per page, and several seconds with 200 kB.

## 3.8.0 - 2026-12-23

### Changed
- `linkpeek/node` reuses connections. After a response was read to the end, its connection is kept for up to 4 seconds and serves the next request to the same host, including the next hop of a same-host redirect. With a simulated 50 ms round trip over HTTP, ten pages on one host took 571 ms instead of 1,012 ms and `checkLinks()` with 30 links took 374 ms instead of 629 ms (`npm run benchmark:network`). Pages whose body linkpeek stops reading early still close their connection.
- Address checks are unchanged for every new connection. A reused connection goes to the address that was checked when it was opened, without another DNS lookup, and is never shared between fetches with a different `allowPrivateIPs` or a custom `lookup`. If the server closed an idle connection, a GET or HEAD request is repeated once on a new one.

### Added
- `npm run benchmark:network` measures both entry points behind a relay with simulated latency: a redirect, several pages on one host, large pages and `checkLinks()`.

## 3.7.0 - 2026-12-23

### Added
- `imageSource` on the preview result (and the exported `ImageSource` type) says where `image` was found: `"og"`, `"twitter"`, `"json-ld"`, `"link"`, `"microdata"`, `"body"` or `"response"`. The `width` and `height` of a body `<img>` are the display size the page asks for, so callers that need the real size of the file can now tell when to probe it. Requested in a review in pkcprotocol/pkc-js.

### Fixed
- `imageWidth` and `imageHeight` no longer take the body `<img>` attributes when the same URL was already found in the head, for example through `<link rel="image_src">`.

## 3.6.7 - 2026-12-11

### Fixed
- A response without a `Content-Type` header is now sniffed from its first 1,445 bytes only, as browsers do. Before, every new chunk re-read the whole body so far, so a server sending whitespace in 1-byte chunks could block the event loop for seconds, past the `timeout`.
- `createPinnedFetch()` in `linkpeek/node` now merges body chunks that arrive in the same event-loop turn (up to 64 KB) before handing them to the response stream. A body sent in 1-byte chunks no longer becomes one stream chunk per byte, which cost hundreds of MB of memory on a 2 MB page. Both found by a security review in pkcprotocol/pkc-js.

## 3.6.6 - 2026-12-09

### Fixed
- `createPinnedFetch()` in `linkpeek/node` now catches malformed HTTP response status lines and headers (such as status codes outside 200–599 or control bytes in the reason phrase) and rejects with `LinkpeekError` (`FETCH_FAILED`) instead of throwing an uncaught exception or hanging the request.
- `isPrivateHost()` and `validateUrl()` now strip trailing dots in linear time instead of using `/\.+$/`, fixing quadratic ReDoS on hostnames with long interior runs of dots.

## 3.6.5 - 2026-12-08

### Fixed
- `image`, `video` and `audio` now prefer an `https:` URL: when a page pairs an `http:` `og:image`, `og:video` or `og:audio` with an `https:` `:secure_url` (the way Open Graph intends), or lists an `http:` `og:image` before an `https:` one. Before, the first `http:` URL won, and callers that only show `https:` media (any https page has to, to avoid mixed content) ended up with no image. `imageWidth` and `imageHeight` follow the chosen image. Found while moving two projects' link previews to linkpeek.

## 3.6.4 - 2026-12-08

### Changed
- The npm package description now names the words people and coding agents search npm for (URL preview, OG, OpenGraph, oEmbed, Twitter Cards, favicons, SSRF-safe, Cloudflare Workers). npm's text search matches the name and description, not the keywords list, so searches like "url preview" or "opengraph" did not find linkpeek. No code changes.

## 3.6.3 - 2026-12-08

### Fixed
- When a response reached `maxBytes` exactly at a chunk boundary, linkpeek waited for one more chunk to learn whether the body had ended. If the server stopped sending at that point, the request timed out and the bytes already read were thrown away. linkpeek now only checks whether the body has already ended, and otherwise returns what it has with `truncated: true`.

## 3.6.2 - 2026-12-08

### Fixed
- In browsers, a redirect made `preview()` return an empty result with `statusCode: 0`. linkpeek asks fetch not to follow redirects so it can check each target, and browsers answer that with an opaque response that hides the status, the `Location` header and the body. linkpeek now throws `LinkpeekError` with code `FETCH_FAILED` instead. Node.js, Bun, Deno and edge runtimes are not affected.

## 3.6.1 - 2026-12-08

### Documentation
- New benchmark run on 3.6.0 against the latest versions of the other packages (2026-12-08): linkpeek is 4.9× faster than the next package on a 500 kB page and about 20× faster than the rest. The README, the comparison notes, the website and the bundled agent skill (`skills/linkpeek/SKILL.md`) use the new numbers.
- The install footprint is now measured at 8 packages and 2.2 MB, so the README and site say 1.5× smaller than the next package instead of 2.4×. Most of the change comes from the dependency tree: `dom-serializer` 3.2.0 now adds a second `entities` package, which also makes a fresh install of older linkpeek versions bigger.

## 3.6.0 - 2026-12-07

### Added
- Two values in the exported `LinkSignal` type: `"generic-title"` and `"redirected-to-other-owner"`. An exhaustive `switch` on `LinkSignal` needs cases for them.

### Changed
- `checkLinks()` and `checkLinksStream()` no longer call two kinds of made-up links `reachable`. Both now come back `unverifiable`, because one GET cannot confirm them:
  - A deep path that answers with only the site's name as its title (or Reddit's own shell title) gets the signal `generic-title`. This covers the shells that Medium, YouTube and Reddit serve for posts that don't exist.
  - A real Reddit post id or X status id under the wrong subreddit or author, which the site redirects to the real owner, gets `redirected-to-other-owner`.
- Neither case is unlinked by `rewriteLinks()` or fails `npx linkpeek check`. Real articles, videos and posts on these sites stay `reachable`, and so do locale roots like `/en-US/`, truncated heads whose title is just the site's name, and share links like `x.com/i/status/<id>`.

## 3.5.1 - 2026-12-07

First published 3.5 release. The v3.5.0 tag failed CI before anything was published, so 3.5.1 ships everything below.

### Added
- A `linkpeek` command. `npx linkpeek <url>` prints preview metadata as JSON. `npx linkpeek check README.md docs/*.md` (or piped text) checks every link and exits with 1 when one is dead, a soft 404, or blocked as suspected exfiltration; 403, 429, 5xx and timeouts count as unverifiable. It uses `linkpeek/node`, so DNS pinning and private-address blocking apply (`--allow-private-ips` opts out), escapes control and bidi characters from fetched pages before printing, and adds no dependencies.
- The AI agents guide and the agent skill show how to give a model a link-metadata tool with the Vercel AI SDK, the Anthropic SDK tool runner and OpenAI function calling (strict mode), built on `preview()` and `sanitizeForAgent()`.

### Changed
- When the image comes from the first body `<img>` (with `includeBodyContent`), `imageWidth` and `imageHeight` now carry that element's numeric `width` and `height` attributes instead of `null`, so callers don't need an extra request to size it.

### Fixed
- The release script formats `jsr.json` after bumping its version, so the release commit passes the lint check.

## 3.5.0 - 2026-12-07

Tagged but not published to npm or JSR. Its changes ship in 3.5.1.

## 3.4.3 - 2026-12-07

### Fixed
- `require("linkpeek")` now works under Jest and other CommonJS tools that can't load ES modules through `require()`. htmlparser2 12 ships ESM only, so the CommonJS build now bundles it instead of requiring it. The ESM build is unchanged, and the tarball grows by about 28 kB.

## 3.4.2 - 2026-12-06

### Added
- The npm package now includes the agent skill at `skills/linkpeek/SKILL.md`, so `npx skills sync` can link it from `node_modules`. The README and AI agents guide show `npx skills add thegruber/linkpeek --skill linkpeek`.

## 3.4.1 - 2026-12-06

First published release of the 3.4 features below. The `v3.4.0` tag never reached npm or JSR: its CI run failed the coverage thresholds, so the publish workflows stopped.

### Fixed
- Added tests for `linkpeek/links` edge cases (indented fences, angle-bracket and reference links, long and hex query strings, network and preview errors, aborts), custom `fetchImpl` on the `linkpeek/node` link checkers, and malformed `Link` headers, bringing coverage back above the CI thresholds.
- `npm run quality` (and so `npm run release`) now runs the same coverage gate as CI, so a release can no longer be tagged from a commit CI will reject.

No runtime code changes from 3.4.0.

## 3.4.0 - 2026-12-06

### Added
- `linkpeek/links` subpath export (`extractLinks`, `checkLinks`, `checkLinksStream`, `rewriteLinks`, `sanitizeForAgent`) and DNS-pinned `checkLinks()` / `checkLinksStream()` exports on `linkpeek/node`, with zero extra runtime dependencies:
  - Provenance-first URL verification: links matching caller-supplied `sources` resolve in 0 ms as `"cited"` with no outbound request.
  - Anti-exfiltration guard (`uncitedQueryPolicy: "guard" | "block" | "strip" | "allow"`) blocks exfiltration-shaped uncited query strings and credential-bearing path segments with `SUSPECTED_EXFILTRATION` before opening a connection, plus optional `allowedHosts` filtering (`DISALLOWED_HOST`).
  - `<head>`-based soft-404 detection catches HTTP 200 "Not Found" titles, deep-path redirects to `/` or error routes, and root canonical collapse, reporting exact evidence in `signals`.
  - Honest observational statuses separate `"dead"` (`404`, `410`, DNS `ENOTFOUND`) from `"unverifiable"` (`403` WAFs, `429`, `5xx`, timeouts).
  - `checkLinksStream()` passes `AsyncIterable<string>` and `ReadableStream<string>` chunks through with 0 ms added latency while verifying completed URLs in parallel on a side channel.
  - `sanitizeForAgent()` strips ASCII control characters, Unicode bidi overrides, zero-width characters, and invisible Unicode Tag Block characters (`U+E0000–U+E007F`), caps field lengths, and tags output with `untrustedExternalMetadata: true`.
- `markdownUrl` result field on `PreviewResult`: discovers `<link rel="alternate" type="text/markdown">` (and `text/x-markdown`) or RFC 8288 HTTP `Link` response headers, resolved and filtered to `http(s)` without fetching.
- Coding-agent skill at `skills/linkpeek/SKILL.md` with SSRF-safe patterns, `linkpeek/links` recipes, and an `open-graph-scraper` field-mapping table.

## 3.3.0 - 2026-12-06

### Added
- `linkpeek/node` subpath export with DNS-pinned `preview()` and `createPinnedFetch()`: built purely on Node.js built-ins (`node:http`, `node:https`, `node:dns/promises`, `node:zlib`) with zero extra dependencies. Resolves each hop once, rejects private/internal IPs before opening a socket, pins the connection to the validated address (closing DNS rebinding while preserving TLS SNI and the `Host` header), handles stacked `gzip`/`deflate`/`br` encodings with pull-based backpressure, and shares the same `LinkpeekError` class identity as `linkpeek`.

## 3.2.1 - 2026-11-25

### Docs and packaging
- Replaced the broken packagephobia install-size badge in the README with shields.io's unpacked-size badge.
- Added missing JSDoc comments on `PreviewOptions`, `PreviewResult` and `validateUrl` for complete API docs on JSR.

No runtime code changes.

## 3.2.0 - 2026-11-16

### Added
- `twitterPlayer` and `twitterPlayerStream` result fields: the `twitter:player` embed URL and its `twitter:player:stream` media URL, resolved and `http(s)` only. Sites such as Suno, YouTube and Spotify use them for playable cards.

### Fixed
- Text fields no longer turn the ideographic space (U+3000) into an ASCII space, so Japanese and Chinese titles keep their spacing. Other whitespace is still collapsed.

## 3.1.1 - 2026-11-16

### Docs and website
- Rewrote the README and the docs site in a plainer voice. The API reference and benchmark numbers are unchanged.
- The `resolveHost` type docs now state the default (no check) and that a failed or empty lookup rejects with a `LinkpeekError` `FETCH_FAILED` carrying the resolver error as `cause`.
- Deno users can install from JSR: `deno add jsr:@thegruber/linkpeek`.

No code changes.

## 3.1.0 - 2026-11-16

### Added
- `videoType` result field: the `og:video:type` MIME type (for example `video/mp4`) when the page has a usable video, or the content type of a direct video URL. Embeds need it to render a `<video>` element with a `<source type>`. It is `null` when there is no video.

## 3.0.0 - 2026-11-16

### Breaking: migrating from 2.x

Most apps upgrade without code changes. Check these if you rely on them:

- **Network failures throw `LinkpeekError` with code `FETCH_FAILED`** (the original error is `cause`). Code that checked `error instanceof TypeError` should check `error.code === "FETCH_FAILED"`. Caller aborts are still rethrown unchanged.
- **New `LinkpeekErrorCode` member `FETCH_FAILED`.** Exhaustive `switch` statements over error codes need a case for it.
- **`<title>` now beats JSON-LD for `title`,** and JSON-LD fields come from the page's main entity. Some titles change, usually for the better: a site-wide `Organization` name no longer becomes the title, and an `Organization`-only page no longer fills `title`/`description` from it.
- **`parseHTML(html, baseUrl)` throws `INVALID_URL`** when `baseUrl` is not an absolute `http(s)` URL, instead of returning made-up `example.com` values.
- **Single-label and internal hosts are private:** `http://intranet/`, `*.internal`, `*.local`, `*.localdomain`, `*.intranet`, `*.private`, `*.corp`, `*.home`, `*.lan`, `*.home.arpa` and `localhost.` variants are blocked unless `allowPrivateIPs: true`.
- **`maxRedirects` and `timeout` cover the whole `preview()` call,** including a meta-refresh hop. `maxRedirects: 0` therefore also stops meta refresh.
- **`PreviewResult` has a new required field, `truncated`.** Code that constructs result objects (mocks, fixtures) must add it.
- **A relative `response.url` from a custom `fetch`** is resolved against the request URL and validated like any redirect target.

### Fixed

- Keep reading `<head>` after a `<noscript>` tracking pixel (Meta Pixel) or an inline `<svg>` sprite. Fast mode used to treat them as the start of `<body>` and drop later Open Graph tags.
- Prefer `<title>` over JSON-LD for `title`, and take JSON-LD fields from the page's main entity only, so a site-wide `Organization` name no longer becomes the title and fields from unrelated entities no longer mix. JSON-LD `@id` references are followed.
- `parseHTML()` throws `LinkpeekError` `INVALID_URL` for a base URL that is not absolute `http(s)`, instead of inventing an `example.com` site name, favicon and canonical URL.
- `isPrivateHost()` normalises hosts like `fetch()` does, catching `2130706433`, `0x7f000001`, `127.1` and `0177.0.0.1`, and blocks internal names: `*.internal` (including `metadata.google.internal`), `*.home.arpa`, `localhost.` variants and single-label hosts.
- Validate the final `response.url` reported by a custom `fetch` that followed redirects itself.
- An unknown `Content-Type` charset label (`charset=bogus`) falls through to the `<meta charset>` prescan.
- `timeout` and `maxRedirects` cover the whole `preview()` call, including the meta-refresh hop.
- Trim and collapse whitespace in text fields; blank values (a whitespace-only `og:title`) count as missing.
- Sniff HTML when `Content-Type` is missing, keep the first `rel=canonical` and `image_src` like every other field, and accept meta refresh written as `0; https://…`.
- Fall back to the JSON-LD `WebPage` description when the main entity has none (Yoast and WordPress graphs), and prefer typed `@graph` entities over an untyped wrapper.
- Check a custom `fetch`'s `response.url` once: a URL that only differs by normalisation or fragment is not resolved a second time.
- Wait for a UTF-8 BOM split across stream chunks before sniffing, and do not report `truncated` when a body ends exactly at `maxBytes`.

### Added

- `resolveHost` option: an opt-in DNS check on the first request and every redirect hop, with no new dependency.
- `FETCH_FAILED` error code: network and DNS failures throw `LinkpeekError` with the original error as `cause`. Previously they propagated as raw `TypeError`s.
- `truncated` result field: `true` when `maxBytes` cut the response before the end of `<head>`.
- JSON-LD `WebSite` name as a `siteName` fallback, scalable (`sizes="any"`/SVG) favicons ranked above small raster icons, and `apple-touch-icon-precomposed`.
- Benchmark fixtures for a head with more than 30 kB of inline CSS/JS and for a head pixel snippet.

### Docs and website

- New documentation site (Next.js + Fumadocs) with a live preview demo, benchmarks, five library comparisons, framework guides (Next.js, React, Cloudflare Workers, Express, AI agents), `llms.txt`, Markdown versions of every page and a ready-made task for coding agents at `/prompt.md`.
- New brand: two eyes peeking over the orange `<head>` band.

## 2.1.7 - 2026-10-29

### Fixed

- Preserve spaces between inline code elements in generated Markdown documentation.

### Changed

- Simplify the documentation with system fonts, a shared reading layout, mobile navigation, and direct headings.
- Complete the API reference, add troubleshooting and a local browser parser, correct runtime guidance, and improve npm README links and social previews.
- Clarify agent examples as optional link-metadata helpers, without claims of improved model accuracy, retrieval, or built-in MCP integration.
- Generate page-specific Markdown and a complete documentation text export from the same HTML, with build checks for links and code fidelity.
- Update the release tooling’s Undici dependency to the patched 7.30.1 release through a scoped override. Runtime dependencies and library behavior are unchanged.

## 2.1.6 - 2026-10-23

This release improves request isolation, preview reliability, and example accessibility.

**Runtime requirement:** Node.js 22.12 or newer. This corrects the previously advertised minimum, which did not support the CommonJS build. The public API and fast/quality defaults remain unchanged.

### Fixed

- Keep custom headers on the original origin across HTTP redirects and meta-refresh.
- Finish fast previews at a complete small head and cancel zero-byte budgets without waiting for body data.
- Honor BOM encoding precedence and ignore inert or invalid charset declarations.
- Ignore template metadata, keep Open Graph image properties together, continue safe media fallbacks, reject invalid dimensions, and traverse nested JSON-LD graphs.
- Cancel stale React preview requests, handle target HTTP errors, improve example accessibility, and bound the playground rate limiter.

### Changed

- Require Node.js 22.12+ for the published ESM/CommonJS package and verify that exact floor in CI.
- Patch development and benchmark dependencies, align npm across CI, enforce install-script approvals, and refresh pinned Actions.
- Extend Bun/Deno streaming and abort checks, test Deno's packed npm consumption, validate benchmark extraction results, and remove the unused entity decoder.
- Correct authentication/cache documentation and make documentation scroll regions keyboard accessible.

## 2.1.5 - 2026-08-26

### Added

- Added a focused feature-request form and routed usage questions and ideas to GitHub Discussions.

### Changed

- Refined the README, npm metadata, GitHub repository metadata, and documentation homepage around high-intent link-preview and URL-metadata language, a faster installation path, clearer trust signals, and community support links.
- Added precise `og-parser` and `web-metadata` npm keywords plus `javascript` and `scraper` GitHub topics.

## 2.1.4 - 2026-08-26

### Added

- Added a dependency-free static documentation site with a compact quick start, API, framework integration, security, and benchmark pages, plus sitemap, social metadata, structured data, and a pinned GitHub Pages workflow.
- Added controlled fast/quality stream probes, large head-first parser fixtures, and raw/gzip ESM size reporting to the local benchmark.
- Added precise npm discovery keywords for link metadata, URL previews, Open Graph parsing, and link unfurling.
- Added a reproducible npm registry-request scorecard with rolling 7-, 28-, and 90-day windows plus the last week's per-version mix.
- Added an AI agent integration guide, a generated documentation-site `llms.txt` index, and discoverable Markdown alternates with honest package-selection and prompt-injection guidance.
- Added a dependency-free local documentation preview command and visible, structured breadcrumbs.

### Changed

- Fast-mode URL previews now cancel the response stream after the HTML head boundary when possible instead of reading until the 30 KB ceiling. Charset detection, exact retained-byte limits, and body-scanning behavior remain intact.
- Refreshed package footprint and same-corpus comparison data, and clarified the limits of entry-file, local-latency, stream-cancellation, competitor, and wire-byte claims.
- Reworked the npm README first screen around immediate installation, a minimal working example, framework recipes, and compact package trust signals.
- Reduced the documentation UI to a conventional dark README-style layout using system fonts, semantic HTML, one small stylesheet, and no client-side JavaScript or UI framework.
- Pointed the package homepage to the searchable GitHub Pages documentation site.
- Kept the repository's optional `llms.txt` reference out of the published tarball because npm discovery does not use it and Google Search gives it no ranking benefit.

### Fixed

- Meta-refresh extraction is now limited to the document head, fixing response-chunk-dependent behavior for invalid refresh tags in the body.

## 2.1.3 - 2026-08-26

### Changed

- Default head-only parsing now stops the tokenizer as soon as the head ends instead of scanning the remaining HTML; refreshed same-corpus benchmarks measure a representative 0.35 ms median on the 489 kB fixture.
- Refreshed the private competitive benchmark dependencies and measured comparison tables, clearing its audit findings, adding Dependabot coverage for the benchmark lockfile, and documenting the Node and TypeScript major-version policy.
- Updated Biome, Vitest, publint, release-it, and the conventional-changelog release plugin to their current compatible releases.

### Fixed

- Caller-triggered aborts during a meta-refresh request are rethrown instead of being mistaken for an unreachable refresh target and returning partial metadata.
- Invalid `timeout` and `maxRedirects` values now fail before fetching with `LinkpeekError` code `INVALID_OPTIONS`, avoiding redirect-limit bypasses and Node timer overflow behavior.
- JSON-LD MIME type matching is now case-insensitive.
- Relative metadata and meta-refresh URLs now resolve against the document's first safe `<base href>`.

### Security

- Hardened metadata storage against inherited-object-property injection and replaced polynomial icon-size matching with a linear parser, resolving the actionable findings from the repository's first CodeQL scan.
- Updated the release dependency tree to remove the reported `undici`, `ip-address`, and `nanoid` advisories; both root and benchmark dependency trees now report zero npm audit findings.
- Restored the full development-tree high-severity audit as a blocking local, CI, and release gate, and added the benchmark lockfile audit to the same gate.

## 2.1.2 - 2026-07-31

### Added

- A package smoke test that exercises both built ESM and CommonJS exports before packing.
- Enforced test-coverage floors in CI.
- Explicit npm lifecycle-script approvals for the build and optional file-watcher dependencies.

### Changed

- Refreshed compatible development tooling, aligned Node type declarations with the Node 22 support floor, tightened TypeScript library checks, and grouped Dependabot minor/patch updates.
- Updated pinned GitHub Actions releases, disabled checkout credential persistence, and added registry-signature verification to publishing.
- Clarified the SSRF threat model and the requirements placed on custom `fetch` implementations.

### Security

- Rejects input URLs containing embedded usernames or passwords.
- Drops credential-bearing extracted metadata URLs.
- Extends literal-IP blocking for current IANA non-global, documentation, benchmarking, dummy, and deprecated address ranges while preserving documented globally reachable protocol-assignment exceptions.
- Updated the development dependency tree to resolve all currently reported npm audit findings.

## 2.1.1 - 2026-06-12

### Changed

- Documentation polish: tightened README wording, added the License section, and trimmed npm
  keywords to a precise set. No runtime changes.

## 2.1.0 - 2026-06-11

### Added

- `LinkpeekError` with machine-readable `code` values (`INVALID_URL`, `UNSUPPORTED_PROTOCOL`, `PRIVATE_NETWORK_BLOCKED`, `SENSITIVE_HEADER`, `INVALID_OPTIONS`, `TOO_MANY_REDIRECTS`, `TIMEOUT`) so callers can branch on failure categories instead of matching message strings. Timeouts now throw a typed `TIMEOUT` error instead of an opaque `AbortError`.
- `signal` option: pass an `AbortSignal` to cancel an in-flight preview. Caller aborts are rethrown as-is and never wrapped as timeouts.
- `fetch` option: inject a custom fetch implementation for proxies, caching layers, or testing.
- `maxRedirects` option (default: 10).
- Charset detection for pages that declare encoding only in `<meta charset>` or `http-equiv` tags (with BOM sniffing). Previously only the `Content-Type` header was honored, producing mojibake for many legacy/CJK/Cyrillic pages.
- Public exports for `validateUrl` and `isPrivateHost` so URLs can be pre-validated before queueing.
- Coverage tooling (`npm run test:coverage`).
- A real Bun runtime smoke test in CI (`test/bun-smoke.ts`); the previous Bun job ran the toolchain under Node via shebangs.

### Changed

- `followMetaRefresh` now follows refreshes with a delay of 10 seconds or less regardless of whether the interstitial page has a title. Previously it only fired when no title was found, which skipped exactly the challenge/interstitial pages the option targets (they all have titles). Slower refreshes are treated as page reloads and ignored.
- Custom request headers are no longer forwarded on cross-origin redirects; redirected origins receive default headers only.
- Custom headers now override defaults case-insensitively (`{"user-agent": ...}` replaces the default instead of fetch merging both values).
- JSON-LD `@graph` payloads: root-level properties are now inspected alongside graph items, and object-valued (non-array) `@graph` no longer discards the entire script.
- Documents that legally omit `<head>`/`<body>` now treat the first flow-content element as the start of the body, enabling the body image fallback and keeping body metadata out of head scope.
- `npm audit` gates (CI, `quality`, `publish:check`) now scope to the runtime dependency tree (`--omit=dev`); the full-tree audit runs non-blocking in CI.
- Tarball now includes `CHANGELOG.md`, and the exports map exposes `./package.json`.
- All GitHub Actions are pinned to commit SHAs (Dependabot keeps the pins fresh), the publish workflow gained a top-level read-only permission default and a CHANGELOG-entry gate, and `npm run typecheck` now also typechecks the test suite.
- Added a same-corpus competitive benchmark harness (`benchmarks/competitive`) and measured footprint/speed comparison tables in the README and `docs/comparison.md`.

### Fixed

- Crash (uncaught `RangeError`) on pages containing escaped out-of-range numeric character references such as `&amp;#x110000;`. Entity decoding is now done exactly once by the HTML parser; the redundant second decode pass that both caused the crash and corrupted legitimate text (`X &amp;amp; Y` became `X & Y` instead of `X &amp; Y`) has been removed. `decodeEntities` itself now maps out-of-range and surrogate code points to U+FFFD per the HTML spec.
- The redirect-limit error path now cancels the final response body before throwing, releasing the connection.
- Non-HTML response bodies are canceled immediately instead of being left undrained.

## 2.0.0 - 2026-06-01

### Breaking: migrating from 1.x

- Node.js 22+ is required (1.x supported Node 20). No API signatures changed:
  if you are on Node 22 or newer, upgrading from 1.x requires no code changes.

### Changed

- Raised the Node.js engine floor to 22+.
- Standardized local and CI installs on npm with a committed `package-lock.json`.
- Updated package exports to provide separate ESM and CommonJS declaration files.
- Made live URL tests opt-in with `LINKPEEK_LIVE_TESTS=1`.
- Updated README, security policy, agent instructions, and contribution guidance for the 2026 support policy.
- Added benchmark tooling, focused comparison documentation, release guidance, discoverability keywords, and `llms.txt`.

### Security

- Validates every HTTP redirect target before following it.
- Rejects common credential-bearing custom request headers before fetching arbitrary preview URLs.
- Blocks additional private, reserved, multicast, IPv4-mapped IPv6, and IPv6 translation address forms that embed private IPv4 targets.
- Filters extracted metadata URLs to `http:` and `https:` for media, canonical, favicon, and oEmbed fields.
- Ensures the public `parseHTML()` fallback URL never returns non-HTTP(S) canonical values.

### Fixed

- Enforces `maxBytes` exactly when a streamed response chunk crosses the configured byte limit.
- Preserves the first duplicate Open Graph/Twitter metadata value instead of overwriting it with later duplicates.
- Handles multi-token `<link rel>` values for canonical, favicon, image source, and oEmbed discovery.
- Parses meta-refresh redirects regardless of meta attribute order.
- Stops default head-only metadata parsing when `<body>` opens, even if `</head>` is omitted.
