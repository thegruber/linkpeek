# linkpeek Comparison Notes

Keep linkpeek's positioning narrow and evidence-based.

## Positioning

Use linkpeek when you need:

- server-side or edge-runtime link preview extraction from a known URL
- Open Graph, Twitter Card, JSON-LD, favicon, canonical, media, and oEmbed discovery
- a small TypeScript package without runtime dependencies
- safe defaults for untrusted preview URLs
- checks for the links in LLM output or docs (`linkpeek/links`)

Do not position linkpeek as:

- a full article extraction framework
- a provider-specific scraper rule ecosystem
- a text-to-first-URL parser
- a fetched oEmbed client
- the fastest metadata scraper

## Tradeoffs

| Package | Good fit | Tradeoff vs linkpeek |
| --- | --- | --- |
| `link-preview-js` | Extracting a preview from a URL or from the first URL in text | Broader text-input API; Node.js fetch path with DNS pinning, larger install |
| `open-graph-scraper` | Node Open Graph/Twitter Card scraping with broader scraper options | Node-oriented and broader than a small preview-card utility |
| `metascraper` | Rule-based metadata extraction with provider-specific packages | More powerful framework; usually more setup and dependency surface |
| `unfurl.js` | Rich Node metadata with fetched oEmbed support | Richer nested output; not focused on small edge-runtime preview extraction |
| `url-metadata` | Broad page metadata extraction | Broader output shape than preview cards |

## Latest measurements (2026-12-08)

Linux x64 (4 vCPU Intel Xeon 2.20 GHz), Node.js 24.22.2, npm 11.19.1. The website's [benchmark page](https://linkpeek.js.org/benchmarks/) renders these numbers from [`website/data/benchmarks.json`](../website/data/benchmarks.json); the three raw harness runs are in [`benchmarks/competitive/results/2026-12-08`](../benchmarks/competitive/results/2026-12-08). linkpeek was measured at commit `d0fb97c` from PR #105 (`dirty: false`), whose preview code matches the published 3.6.0; only the CLI help text differs. The previous run is kept in [`results/2026-11-15`](../benchmarks/competitive/results/2026-11-15) (linkpeek 3.0.0 on a 2 vCPU machine: 1.44, 1.58, 0.73 and 2.76 ms); do not mix the two tables.

Same-corpus speed, median of three run medians in ms per end-to-end preview:

| Package | og-standard (611 B) | all-fields (2.3 kB) | recipe-blog (724 B) | large (500 kB) |
| --- | ---: | ---: | ---: | ---: |
| linkpeek 3.6.0 | 0.93 | 0.88 | 0.52 | 1.56 |
| unfurl.js 6.4.0 | 0.68 | 0.53 | 0.35 | 7.64 |
| link-preview-js 6.0.1 (fetch+parse)* | 1.17 | 1.30 | 0.80 | 32.75 |
| open-graph-scraper 6.14.0 (fetch+parse)** | 1.25 | 1.44 | 1.02 | 240.50 |
| url-metadata 6.3.1 | 1.89 | 1.94 | 1.46 | 34.18 |
| metascraper 5.59.3 (+7 rules) | 1.97 | 1.15 | 1.42 | 60.80 |

\* link-preview-js rejects private IP-literal hosts and is measured via native fetch plus `getPreviewFromContent()`.
\*\* open-graph-scraper rejects non-public addresses with no opt-out (since 6.13.0) and is measured via native fetch plus `ogs({ html })`. Tables before 2026-11-14 measured its own fetch path, so its large-page number is not comparable across those dates.

The three runs were taken only while the machine was otherwise idle (load average below 0.8 at the start and below 1.5 at the end of each run); earlier attempts that day under load from other work were discarded. linkpeek's and unfurl.js's large-page medians stayed within 10% across the runs, and every small-page median within about 10%. metascraper (36, 61 and 63 ms) and url-metadata (32, 43 and 34 ms) moved more on the large page, so read those two as ranges.

Clean install footprint (`npm install --ignore-scripts`, same command as below):

| Package | Version | Installed packages | `node_modules` |
| --- | --- | ---: | ---: |
| linkpeek (2026-12-24, see below) | 4.1.0 | 1 | 636 KiB |
| linkpeek | 3.6.0 | 8 | 2,216 KiB |
| unfurl.js | 6.4.0 | 16 | 3,236 KiB |
| link-preview-js | 6.0.1 | 18 | 8,152 KiB |
| url-metadata | 6.3.1 | 30 | 10,728 KiB |
| open-graph-scraper | 6.14.0 | 28 | 14,112 KiB |
| metascraper + 7 rules | 5.59.3 | 126 | 83,964 KiB |

linkpeek 4.1.0 bundles the parts of `htmlparser2` it uses and has no runtime dependencies. Its row was measured on 2026-12-24 with the same command on the tarball from `npm pack`, on Node.js 24.22.2; linkpeek 4.0.0 took 8 packages and 2,288 KiB in the same session. The other packages were not reinstalled that day.

The previous table listed linkpeek 2.1.7 at 7 packages and 1,360 KiB. Reinstalled on 2026-12-08, 2.1.7 is also 8 packages and 1,892 KiB: `dom-serializer` 3.2.0 (2026-12-03) now pulls `entities` 9 next to htmlparser2's `entities` 8. linkpeek's own files grew by about 320 KiB: the `linkpeek/node` and `linkpeek/links` entry points, and since 3.4.3 a copy of htmlparser2 in the CommonJS build (about 90 KB) so Jest and other CommonJS loaders can require it.

Honest reading: unfurl.js is faster than linkpeek on every small fixture on this machine; the gap is about a quarter of a millisecond. unfurl.js (like url-metadata) requests pages with `node-fetch` over Node's `http` module, which costs less per request than the platform `fetch` that linkpeek 3.6 used on every runtime. Since 4.0 linkpeek uses Node's `http` modules on Node.js too, so these numbers do not describe 4.0; repeat the run before quoting it for 4.x. Among the packages measured on `fetch`, linkpeek is fastest on every fixture. On the large head-first fixture linkpeek is about 4.9× faster than unfurl.js and 20× or more faster than the other packages because it stops after the head.

### Security changes since August (verified 2026-11-14)

- `open-graph-scraper` 6.13.0 (2026-10-29) limits requests to HTTP(S) destinations whose **resolved** IP addresses are public, checks redirect destinations before requesting them, and ignores custom Undici dispatchers ([README](https://github.com/jshemas/openGraphScraper#readme)).
- `link-preview-js` 6.0.0 (2026-11-10) resolves every hostname, including each redirect hop, with `dns.lookup`, rejects private results, and pins the connection to the checked addresses through an Undici dispatcher to defeat DNS rebinding. `resolveDNSHost: false` disables resolution ([README](https://github.com/OP-Engineering/link-preview-js#readme)).
- linkpeek validates hostnames and literal IPs on the initial URL and every redirect. On Node.js it also resolves each hop once, rejects private answers, and pins the socket to the validated IP with no extra dependencies: since 4.0 with every import, from 3.3.0 to 3.x only with `linkpeek/node`. On other runtimes and in the JSR package the platform `fetch` resolves hostnames, and the opt-in `resolveHost` checks each hop's DNS answers without pinning. Keep that Node.js vs. other runtimes distinction clear in any security comparison.

## Measured install footprint (2026-08-26)

Pinned published versions installed into clean directories on Darwin 25.6 arm64 with Node.js 24.15.0 and npm 11.12.1:

| Package | Version | Published | Installed packages | `node_modules` |
| --- | --- | --- | ---: | ---: |
| linkpeek | 2.1.4 | 2026-08-26 | 7 | 1.2 MB |
| unfurl.js | 6.4.0 | 2024-02-13 | 16 | 3.0 MB |
| link-preview-js | 5.0.0 | 2026-07-31 | 18 | 7.2 MB |
| open-graph-scraper | 6.12.0 | 2026-06-26 | 27 | 10.3 MB |
| url-metadata | 5.10.0 | 2026-08-02 | 30 | 9.8 MB |
| metascraper + 7 rules | 5.56.2 | 2026-08-17 | 129 | 76.2 MB |

Reproduce the table with the exact package set:

```bash
measure_install() (
  label="$1"
  shift
  probe_dir="$(mktemp -d)"
  cd "$probe_dir"
  npm init -y >/dev/null
  npm install --ignore-scripts --no-fund --no-audit "$@" >/dev/null
  printf '%s: ' "$label"
  node -e "const l=require('./package-lock.json');process.stdout.write(String(Object.keys(l.packages).filter(Boolean).length))"
  du -sk node_modules | awk '{print " packages, " $1 " KiB"}'
)

measure_install linkpeek linkpeek@2.1.4
measure_install unfurl.js unfurl.js@6.4.0
measure_install link-preview-js link-preview-js@5.0.0
measure_install open-graph-scraper open-graph-scraper@6.12.0
measure_install url-metadata url-metadata@5.10.0
measure_install metascraper \
  metascraper@5.56.2 metascraper-author@5.56.2 \
  metascraper-date@5.56.2 metascraper-description@5.56.2 \
  metascraper-image@5.56.2 metascraper-publisher@5.56.2 \
  metascraper-title@5.56.2 metascraper-url@5.56.2
```

## Published package artifact

The published linkpeek 2.1.4 tarball is 30,592 bytes with 8 files. Its ESM entry is 30,171 bytes raw and 8,144 bytes at gzip level 9. This excludes the external `htmlparser2` dependency and is not a full application-bundle measurement.

Reproduce directly from the npm registry artifact:

```bash
artifact_dir="$(mktemp -d)"
npm pack linkpeek@2.1.4 --pack-destination "$artifact_dir"
mkdir "$artifact_dir/unpacked"
tar -xzf "$artifact_dir/linkpeek-2.1.4.tgz" -C "$artifact_dir/unpacked"
wc -c "$artifact_dir/unpacked/package/dist/index.js"
gzip -9 -c "$artifact_dir/unpacked/package/dist/index.js" | wc -c
```

## Same-corpus speed benchmark (2026-08-26)

Generated by the dedicated harness in [benchmarks/competitive](../benchmarks/competitive)
(identical URLs served from a local HTTP server, same Node process, defaults
plus only the options each package needs to reach localhost, satisfying this
document's claim policy). Representative median from three runs, in ms per
end-to-end preview on Darwin 25.6 arm64, Node v24.15.0, and npm 11.12.1. The linkpeek row was measured from the repository worktree that became 2.1.4; competitor rows use the pinned published versions:

| Package | 0.6–2.3 kB pages | 489 kB page |
| --- | ---: | ---: |
| linkpeek 2.1.4 | 0.12–0.23 | 0.37 |
| unfurl.js 6.4.0 | 0.08–0.16 | 2.69 |
| link-preview-js 5.0.0 (fetch+parse)* | 0.18–0.31 | 16.72 |
| url-metadata 5.10.0 | 0.39–0.61 | 15.81 |
| metascraper 5.56.2 (+7 rules) | 0.28–0.40 | 19.03 |
| open-graph-scraper 6.12.0 | 0.30–0.52 | 232.44 |

\* link-preview-js rejects IP-literal hosts since its CVE fix and cannot fetch
from a local server; measured via `getPreviewFromContent()` with native fetch.

Honest reading: on small pages linkpeek and unfurl.js are tied within noise. On
the large head-first fixture, linkpeek's byte cap and early stop avoid most body
work. The controlled stream probe measures requested source chunks and retained
decoded-body bytes, not exact network wire bytes. Do not quote the small-page
column as "fastest" or infer live-network latency from this local benchmark.

### Running the current harness

The table above is a historical measurement of the listed versions, not a claim
about the current checkout. The current benchmark lockfile includes security
updates (including url-metadata 6.3.1). Every warmup and timed result must match
the fixture's expected title; failed extraction is reported separately from latency.

```bash
npm run build
npm ci --prefix benchmarks/competitive
npm run bench --prefix benchmarks/competitive
npm run bench --prefix benchmarks/competitive -- --json
```

JSON output includes commit/dirty state, package versions, runtime/platform, adapter options,
iterations, and per-fixture results. Use repeated runs on an idle machine before
publishing a new comparison; do not mix results from different environments.

## Security and runtime notes (sourced, as of 2026-08-26)

Verify each claim against the source before citing it in marketing material. This data ages.

- `link-preview-js`: HIGH-severity SSRF advisory [GHSA-4gp8-rjrq-ch6q](https://github.com/advisories/GHSA-4gp8-rjrq-ch6q) (CVE-2026-43897, published 2026-05-05) affects versions through 4.0.0; the benchmarked 5.0.0 release contains the advisory's fix.
- `unfurl.js`: the [repository is archived](https://github.com/jacktuck/unfurl) and there has been no release since 2024-02; SSRF-protection PR [jacktuck/unfurl#117](https://github.com/jacktuck/unfurl/pull/117) (2026-05) documents that URLs pass to node-fetch without destination validation; unmerged at time of writing.
- `open-graph-scraper`: the full package is Node-oriented; maintainers point edge/parse-only consumers to `open-graph-scraper-lite` in issues [#203](https://github.com/jshemas/openGraphScraper/issues/203) and [#252](https://github.com/jshemas/openGraphScraper/issues/252).
- `url-metadata`: uses `node-fetch` and Node HTTP plumbing. Issue [#103](https://github.com/laurengarcia/url-metadata/issues/103) was fixed in 5.2.2; [#92](https://github.com/laurengarcia/url-metadata/issues/92) documents a narrower Node-stream compatibility problem and does not prove failure in every edge runtime.
- `metascraper`: actively maintained (Microlink); browser/edge described as "not oriented for that" ([#746](https://github.com/microlinkhq/metascraper/issues/746)).
- linkpeek's own documented limit: outside Node.js, and in the JSR package, linkpeek relies on platform `fetch` for DNS resolution, so DNS-rebinding protection varies by runtime (see SECURITY.md); on Node.js, linkpeek closes the rebinding window since 4.0 by pinning every hop's socket to its validated DNS answer. State both honestly in any security-focused comparison.

## Claim Policy

- Use `npm run benchmark` for local parser and package-footprint regression checks.
- Use `npm run benchmark:network` for connection handling with simulated latency; it compares linkpeek's own entry points, not other packages.
- Use `npm run benchmark:live` only as a network smoke check.
- Do not make competitive speed claims without a dedicated benchmark harness that uses the same corpus for every package.
- Refresh package metadata with `npm view` before release notes, launch posts, or marketing pages.
- Re-measure the footprint table and re-verify the sourced notes above before any launch post; update the dates when you do.
