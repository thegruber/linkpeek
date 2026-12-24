# Contributing to linkpeek

Thanks for your interest in contributing.

## Development setup

1. Install dependencies from the committed npm lockfile:

```bash
npm install --global npm@11.21.1
npm ci
```

The published library supports Node.js 22.12+ (including CommonJS). Use a
current patched Node 24 release for development and npm 11.21.1, matching CI.
`.npmrc` requires explicit approval of dependency install scripts through
`allowScripts` in `package.json`; review new scripts before changing that list.
The scoped `get-uri` → `basic-ftp` override supplies the patched FTP client
until upstream updates its dependency range.

2. Run the full quality gate (lint, typecheck, tests with the CI coverage thresholds, audit, build, package checks):

```bash
npm run quality
```

Individual steps are also available: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm run package:check`, `npm run benchmark`.

3. Run live URL tests only when intentionally checking network extraction quality:

```bash
LINKPEEK_LIVE_TESTS=1 npm run test
```

## Useful commands

```bash
npm run benchmark   # parser modes, retained bytes, stream probe, package size
npm run benchmark:network   # connection reuse with simulated latency
npm run downloads   # npm download trend and per-version mix
LINKPEEK_LIVE_TESTS=1 npm run test   # opt-in live network tests
```

`npm run downloads` reads the official npm download API, compares the latest 7- and 28-day windows with their preceding periods, and shows the last week's per-version mix. Registry downloads are tarball requests—not unique users or confirmed installations—so evaluate them alongside current-version share, distinct dependent repositories, and GitHub's unique traffic.

## Development guidelines

- Add no runtime dependencies. `htmlparser2` is bundled at build time; an advisory for it needs a new linkpeek release.
- Preserve fast-path behavior:
  - head-only parsing
  - streaming fetch with byte limit
  - early exits where possible
- Add tests for every behavior change.
- Prefer fixture-based tests for determinism.
- Keep live URL tests opt-in; CI should not depend on third-party websites.
- Keep public API changes backward compatible unless a major release is intended.
- Keep npm as the source of truth for installs and publishing.
- Do not commit generated tarballs or non-npm lockfiles.
- Keep benchmark and competitor claims tied to reproducible commands in `docs/comparison.md`.

## Pull request checklist

- [ ] Tests added or updated for every behavior change
- [ ] `npm run quality` passes
- [ ] `npm run benchmark` run (if performance, package-size, or comparison docs changed)
- [ ] README and CHANGELOG updated (if behavior or public API changed)

## Commit style

Use short, descriptive commits focused on one logical change.

Examples:

- `fix: improve og:image fallback resolution`
- `perf: stop parse once head closes`
- `docs: add benchmark usage notes`

## Reporting issues

Please include:

- URL being previewed
- expected metadata vs actual metadata
- Node.js version
- minimal reproducible snippet

## Maintenance and releases

Start with a fixture for a reported bug, a documentation correction, or a review of an open PR. For a deprecation, document the replacement in the changelog and keep the old API until a major release.

1. Start from a clean, up-to-date `main` that already includes a dated `## x.y.z - YYYY-MM-DD` changelog entry. Use Node 24 and the npm version in `packageManager`.
2. With GitHub release access and `GITHUB_TOKEN` set, run `npm run release -- patch --ci` (choose `minor` or `major` as appropriate). This runs quality checks, updates versions, pushes the commit and tag, and creates the GitHub release with a CycloneDX inventory.
3. Check both Publish and JSR for the tag. If npm is still processing the version, rerun only `verify` once it appears. For a digest mismatch, [rebuild the tag](https://linkpeek.js.org/trust/#verify) before taking action. Treat an unexplained mismatch as a [security report](SECURITY.md). Do not rerun the publish job for an existing version.

For a planned handover, have the incoming maintainer reproduce a release and review the next one together. Announce the change publicly, verify the new maintainer's own GitHub, npm and JSR access and update the [maintenance page](https://linkpeek.js.org/trust/). Never transfer personal tokens.

For a file-based audit, run [OpenSSF Scorecard](https://github.com/ossf/scorecard) with `scorecard --local=. --show-details` in a fresh clone before installing dependencies. This skips hosted settings such as branch protection.
