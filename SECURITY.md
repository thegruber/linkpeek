# Security Policy

## Supported Versions

Security updates are applied to the latest published version of `linkpeek`.

## Reporting a Vulnerability

Please do not open public issues for security vulnerabilities.

Use GitHub's private vulnerability reporting or open a private GitHub security advisory for this repository. Include:

- affected version
- reproduction steps or proof of concept
- expected and actual impact
- runtime environment (Node, Bun, Deno, edge runtime)

If private advisory tooling is unavailable, open a public issue with minimal detail and ask for secure maintainer contact.

## Security Model

`linkpeek` is designed for server-side metadata extraction from untrusted URLs. It validates the initial URL and each HTTP redirect before fetching the next target.

By default, `preview()` blocks:

- URLs containing embedded usernames or passwords
- localhost, `localhost.` and `.localhost` hosts
- single-label hosts such as `http://intranet/` or `metadata`
- internal names under `.local`, `.localdomain`, `.internal` (including `metadata.google.internal`), `.intranet`, `.private`, `.corp`, `.home`, `.lan` and `.home.arpa`
- every IPv4 spelling the URL parser accepts, such as `127.1`, `0x7f000001` and `2130706433`
- private, link-local, cloud-metadata, multicast, documentation, benchmarking, reserved, and other non-global special-use IPv4 ranges
- IPv6 loopback, unique-local, link-local, multicast, documentation, benchmarking, discard, dummy, deprecated, and other non-global special-use ranges
- IPv6 forms that embed a blocked IPv4 address

Extracted metadata URLs for image, favicon, canonical, video, audio, and oEmbed fields are filtered to credential-free `http:` and `https:` URLs.

Custom request `headers` reject common credential-bearing names, including cookies, authorization headers, API keys, and token headers.

## Caller Responsibilities

- Do not try to pass user cookies, authorization headers, internal API keys, or service tokens to arbitrary preview URLs.
- Keep `allowPrivateIPs` set to `false` for public user input.
- Custom `fetch` implementations must honor `RequestInit.redirect: "manual"` and the supplied abort `signal`.
- Treat all returned metadata as untrusted content.
- Apply your own rate limits and abuse controls around public preview endpoints.
- Use network-level egress controls when previewing hostile public input so the runtime cannot reach internal services.

## Known Limits

Runtime `fetch` implementations own DNS resolution and connection establishment. Protection against DNS rebinding therefore varies by runtime. On Node.js, linkpeek resolves each hop once, rejects private answers before opening a socket, and connects directly to the validated IP, which closes the DNS-rebinding window. The `linkpeek` and `linkpeek/links` imports do this since 4.0; in 3.x, import from `linkpeek/node`. Other runtimes, the JSR package and calls with your own `fetch` do not pin the address. There, pass `resolveHost` (for example a `node:dns/promises` lookup) to check DNS answers for every hop; it narrows rebinding but does not close it when `fetch` resolves the name again. If your threat model includes hostile DNS or internal network segmentation requirements, also run `linkpeek` in a network sandbox that cannot reach internal services.

The special-use address blocklist follows current IANA registries, but network-level policy remains the stronger control and should not be replaced by an application-level blocklist alone.

## Bundled Code

Since 4.1, `linkpeek` has no runtime dependencies. The npm package contains the parts of `htmlparser2` and `entities` it uses, listed with their versions in `dist/THIRD-PARTY-LICENSES.txt` and in the release's CycloneDX file. `npm audit` in your project cannot see bundled code, so fixes for it arrive as a new `linkpeek` release. CI fails on any published advisory for a bundled package.

## Response Targets

- Initial response: within 7 days
- Triage and severity assessment: within 14 days
- Patch and release timeline: depends on severity and exploitability
