# linkpeek

## Local checks

Install with `npm ci`. Use `npm run quality` for the full gate. See `package.json` for individual commands. For documentation use `npm ci --prefix website`, then `npm run docs:dev` or `npm run docs:build`. Keep live tests and live benchmarks opt-in. Store private Claude preferences only in ignored `CLAUDE.local.md`.

## Concept
- linkpeek is a fast, safe link layer with two jobs: preview a link (`linkpeek`) and check the links a model or an author wrote (`linkpeek/links`). Link previews lead in every description because people search for them; link checks come second. New features must serve one of the two jobs.
- Docs, examples, `context7.json`, the skill and the agent prompt teach one import rule: `linkpeek` and `linkpeek/links` on every runtime. `linkpeek/node` appears only for `createPinnedFetch()`. Change these places together: `README.md`, `llms.txt`, `context7.json`, `skills/linkpeek/SKILL.md`, `website/lib/{shared,llms,agent-prompt}.ts`, `website/app/llms.txt/route.ts` and `website/content/docs`.

## Architecture
- `src/types.ts`: public TypeScript interfaces
- `src/errors.ts`: `LinkpeekError` with machine-readable `code` values
- `src/resolve.ts`: safe URL resolution helpers
- `src/parse.ts`: SAX parser using `htmlparser2` (entities are decoded exactly once, by htmlparser2; never re-decode its output)
- `src/validate.ts`: URL validation and private-host (SSRF) checks
- `src/fetch.ts`: streaming fetch, byte limit, validation of every redirect, charset detection
- `src/links.ts`: link extraction and checks (`linkpeek/links`)
- `src/lookups.ts`: opt-in Internet Archive and domain registry lookups for `checkLinks()`; the only code that sends data to third parties, so it stays off by default
- `src/index.ts`: public API (`preview`, `parseHTML`, `presets`, `validateUrl`, `isPrivateHost`, `LinkpeekError`)
- `src/node.ts`: DNS-pinned `preview`, `checkLinks`, `checkLinksStream` and `createPinnedFetch` (`linkpeek/node`)
- `src/index.node.ts`, `src/links.node.ts`: what `linkpeek` and `linkpeek/links` load on Node.js, through the `node` condition in `package.json`. The edge, browser, Bun and Deno conditions come first so bundlers that also set `node` keep the portable build.
- `src/cli.ts`, `src/bin.ts`: the `linkpeek` command

## Agent skills
- The only skill this repository publishes is `skills/linkpeek/SKILL.md` (it ships in the npm package). Keep third-party skills (UI, animation, design) out of git: `.agents/skills/` and `.claude/` are ignored, because agentskill.sh and `npx skills add thegruber/linkpeek` list every `SKILL.md` in the repository under linkpeek. To get the docs site's UI and animation skills back in a fresh checkout, run `git archive v3.5.1 .agents/skills .claude/skills | tar -x` (the files land untracked and ignored).

## Documentation site
- `website/` is a separate private Next.js + Fumadocs package with its own lockfile, exported statically to GitHub Pages at `https://linkpeek.js.org/` (a free JS.ORG subdomain, listed in js-org/js.org `cnames_active.js`; the custom domain is set in the repository's Pages settings). The old `thegruber.github.io/linkpeek/` URLs redirect there. It never adds dependencies to the published package.
- Pages are MDX in `website/content/docs`; sidebar order lives in the `meta.json` files. Keep existing routes and their trailing slashes: they are indexed URLs.
- Benchmark numbers on the site come only from `website/data/benchmarks.json`; charts and Markdown exports render from it.
- `npm run build --prefix website` also runs `scripts/check-site.mjs` (one H1, canonical, social tags, JSON-LD, Markdown twins, links, sitemap). Keep it passing.

## Brand
- The mark is two white eyes peeking over a signal-orange `#ff5b1f` band (the `<head>`) on a charcoal `#232323` square; the wordmark is plain "linkpeek" in Geist Medium, with no partial underline (it split the name and read like a hover state). Orange is ours: blue is the category default and green belongs to the similarly named getlinkpeek.com. Geometry lives in `website/lib/mark.json` and drives the logo, favicon and the giant dithered art. Brand files are in `assets/brand/`.
- Light only, like a printed spec sheet (inspired by aspensearch.com, not copied): white paper, charcoal ink `#232323`, 1px charcoal rules cutting the page into rectangles, light grey `#d9d9d9` for big shapes, pale orange `#ffe6dc` blocks and signal orange `#ff5b1f` as the only colour (it marks what linkpeek reads). Ordered-dither canvas art is the only texture. Geist for text, Geist Mono for small uppercase labels, code and data. Square corners.

## Demo preview endpoint
- `demo-api/` is the Vercel project `computerfeelings/linkpeek-playground` (`https://linkpeek-playground.vercel.app/api/preview`), used by the homepage's "try any URL" demo. It deploys from Git with root directory `demo-api` (production from `main`); builds are skipped when the last commit does not touch `demo-api/`.
- Keep its defenses together: docs-origin allowlist, per-hop DNS check in `lib/guard.ts` (tested in `test/demo-api.test.ts`), 5 s timeout, metadata-only JSON, day-long edge cache, and the Vercel firewall rate limits (20/min and 200/h per IP on `/api/preview`).

## Design Rules
- Runtime dependency policy: none. `htmlparser2` is a development dependency that `tsup` bundles into `dist/`; add nothing to `dependencies`. The build writes the bundled packages' licenses to `dist/THIRD-PARTY-LICENSES.txt`. Users get fixes for bundled code only through a linkpeek release, so `scripts/audit-bundled.mjs` fails `npm run package:check` on any advisory for it: update and release then. JSR publishes the source instead and loads `htmlparser2` through `imports` in `jsr.json`; keep its range equal to `package.json`.
- Default mode is fast: 30 KB, head-first parsing, no body scan, no meta-refresh. Only while the head has no title yet does it read on, up to 1 MB. A `maxBytes` the caller sets, and so every preset, stays a hard limit.
- `presets.quality` may trade speed for better extraction: 200 KB, body JSON-LD/image fallback, meta-refresh.
- Do not change the ESM output path: `dist/index.js` is the ESM file because `"type": "module"`.
- Package exports must keep separate ESM and CJS declaration files:
  - import types: `./dist/index.d.ts`
  - require types: `./dist/index.d.cts`
- Node support starts at Node 22.12 (including CommonJS). Node 20 is EOL and must not be reintroduced to CI or docs.

## Security Rules
- Validate the initial URL and every HTTP redirect before fetching the next target.
- Keep private/internal IPs blocked by default; `allowPrivateIPs` is an explicit opt-in.
- Extracted metadata URLs for image, favicon, canonical, video, audio, and oEmbed must only return `http:` or `https:`.
- Never recommend forwarding user cookies, authorization headers, or internal service tokens to arbitrary preview URLs.
- On Node.js every npm entry point pins DNS by default. Elsewhere platform `fetch` owns final DNS resolution; document SSRF limits honestly.

## Testing
- Fixture and mock tests are the default; keep them deterministic and fast.
- Live URL tests must remain opt-in behind `LINKPEEK_LIVE_TESTS=1`.
- Add tests before behavior changes. For parser/fetch/security changes, first verify the new test fails, then implement.
- Run `npm run quality` before a pull request.
- Benchmark claims must be generated from `npm run benchmark`, `npm run benchmark:network`, the competitor run (`npm run build`, `npm ci --prefix benchmarks/competitive`, `npm run bench --prefix benchmarks/competitive`) or documented npm registry commands. Do not invent performance or competitor numbers.

## CI/CD
- GitHub Actions runs lint, typecheck, test, build, audit, and package checks on Node 22, 24, and 26.
- Bun and Deno smoke coverage must remain in CI.
- npm is the source of truth for installs and publishing; keep `package-lock.json` committed.
- Do not commit lockfiles of other package managers or generated tarballs.

## Release Workflow
1. Give the new version a dated `CHANGELOG.md` heading, `## <version> - YYYY-MM-DD` (release-it and the publish workflow refuse to run without it; the section becomes the release notes).
2. Run `npm run release -- <patch|minor|major> --ci` with a `GITHUB_TOKEN` that can create
   releases. release-it runs the full quality gate, bumps the version, tags `v<version>`,
   pushes, and creates the GitHub release.
3. The GitHub release triggers `publish.yml`, which re-runs CI and publishes to npm through
   trusted publishing with provenance. Do not add long-lived npm tokens.
4. The same release triggers `jsr.yml`, which publishes `@thegruber/linkpeek` to JSR from
   `src/` through GitHub OIDC (no token). release-it keeps `jsr.json`'s version in sync;
   the workflow refuses to publish when it differs from `package.json`.
