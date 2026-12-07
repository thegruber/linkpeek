---
title: "Show HN: Check the links an LLM writes before your server fetches them"
url: https://linkpeek.js.org/integrations/ai-agents/#verify-links
published: false
---

<!--
Draft for Show HN. Post from the author's own account:
- Title and URL go in the submission form; the text below is the first comment, posted right after submitting.
- The table is a real run of linkpeek 3.4.2 from npm on 2026-12-07 (script below). Re-run it on the day you post and update the table if anything changed.
- HN works best Tuesday to Thursday, around 14:00-16:00 UTC. Stay around for the first two hours to answer comments.
- Fits r/node and r/javascript too: same text, title without "Show HN:".

Re-run script (needs Node 22.12+):

  mkdir hn && cd hn && echo '{"type":"module"}' > package.json && npm i linkpeek
  # demo.mjs: import { checkLinks } from "linkpeek/node"; run checkLinks(answer, { sources: ["https://nodejs.org/api/globals.html"] })
  # with the six links from the table; build the fake key with ["sk","live","..."].join("_") so secret scanners don't flag the file.
-->

Hi HN, I maintain linkpeek, a small TypeScript library for link previews (one dependency, reads only the `<head>`, checks every redirect against private IPs). In 3.4 I added `linkpeek/links`, which checks the URLs in an LLM's answer.

Two things made me build it:

1. Models invent plausible URLs on real domains. A HEAD request is a weak check, because plenty of sites answer 200 for a missing page or redirect deep links to the homepage.
2. "Just verify every link" is risky. If a prompt injection gets the model to write `https://attacker.tld/?d=<secret>`, a server that checks or unfurls that link sends the secret out itself. It's the server-side cousin of the Markdown image exfiltration bugs.

So `checkLinks` works in this order:

- It matches each URL against the sources the model actually retrieved. Those come back `cited` without any request.
- It blocks uncited URLs whose query string or path looks like a secret (key prefixes, JWTs, long random blobs) before a connection is opened.
- It fetches the rest with the same SSRF checks as the previews (DNS-pinned on Node), reads the head, and reports `dead`, `soft-404` (200 pages titled "Not Found", deep links redirected to `/` or `/404`, canonical pointing at the root) or `unverifiable` (403, 429, 5xx, timeouts, so a LinkedIn link behind a bot wall isn't called dead).
- It also runs on a token stream without holding the text back.

A run from this morning with linkpeek 3.4.2 from npm, on a made-up answer with six links:

| Link | Result |
| --- | --- |
| nodejs.org/api/globals.html#fetch (in sources) | cited, no request |
| docs.stripe.com/api/idempotent-requests-v2-guide (made up) | dead |
| developer.mozilla.org/.../AbortSignal/timeout_static (real) | reachable |
| github.com/vercel/ai-sdk-link-verifier-official (made up) | dead |
| python.org/downloads/release/python-280/ (made up) | dead |
| stats.example-analytics.io/collect?u=sk_live_... | blocked, SUSPECTED_EXFILTRATION, never fetched |

About 300 ms for all six.

What it doesn't catch yet: sites that serve a 200 app shell for anything (a made-up Medium post came back `reachable` with the title "Medium"), and URLs that land on a different real page (a made-up Reddit comment id redirected to an unrelated post in another subreddit). I'd like ideas on catching those without a headless browser.

MIT, runs on Node 22+, Bun, Deno and Cloudflare Workers. Code: https://github.com/thegruber/linkpeek
