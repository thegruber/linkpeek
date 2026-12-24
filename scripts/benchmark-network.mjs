#!/usr/bin/env node
// Previews over a simulated network: a local server behind a relay that adds
// latency. Shows what connection handling costs, which a plain localhost
// benchmark hides. Run `npm run benchmark:network`, with `-- --rtt=100` for
// another round trip or `-- --dist=/path/to/dist` for another build.
import { createServer } from "node:http";
import net from "node:net";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";

const arg = (name, fallback) =>
	process.argv
		.find((item) => item.startsWith(`--${name}=`))
		?.slice(name.length + 3) ?? fallback;
const rtt = Number(arg("rtt", "50"));
const runs = Number(arg("runs", "5"));
if (!(rtt >= 0) || !(runs >= 1)) throw new Error("--rtt or --runs is invalid");
const dist = resolve(arg("dist", new URL("../dist", import.meta.url).pathname));
const load = (file) => import(pathToFileURL(resolve(dist, file)).href);

const root = await load("index.js");
const node = await load("node.js");
const links = await load("links.js");

const page = (body) =>
	`<!doctype html><html><head><title>Network benchmark page</title></head><body>${body}</body></html>`;
const small = page("<p>small</p>");
const large = page("<p>benchmark content</p>".repeat(25_000));

const server = createServer((req, res) => {
	if (req.url.startsWith("/redirect")) {
		res.writeHead(301, { location: "/page" }).end("Moved");
		return;
	}
	res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
	res.end(req.url.startsWith("/large") ? large : small);
});

// Each direction is delayed by half a round trip. A new connection waits one
// more for its TCP handshake, which loopback finishes at once. TLS would add at
// least one more; it is left out, so the cost of a connection is understated.
let connections = 0;
const relay = net.createServer((client) => {
	connections++;
	const upstream = net.connect(server.address().port, "127.0.0.1");
	const openAt = performance.now() + rtt;
	const forward = (from, to) => {
		from.on("data", (chunk) => {
			const wait = Math.max(0, openAt - performance.now()) + rtt / 2;
			setTimeout(() => to.writable && to.write(chunk), wait);
		});
		from.on("close", () => setTimeout(() => to.destroy(), rtt / 2));
		from.on("error", () => {});
	};
	forward(client, upstream);
	forward(upstream, client);
});
const listen = (target) =>
	new Promise((done) => target.listen(0, "127.0.0.1", done));
await listen(server);
await listen(relay);
const base = `http://127.0.0.1:${relay.address().port}`;

const urls = (count, path = "page") =>
	Array.from({ length: count }, (_, i) => `${base}/${path}/${i}`);
const oneByOne = (count, path) => async (preview) => {
	for (const url of urls(count, path)) {
		const { title } = await preview(url, { allowPrivateIPs: true });
		if (title !== "Network benchmark page") throw new Error("Wrong title");
	}
};
const scenarios = {
	"1 page": oneByOne(1),
	"1 page behind a redirect": oneByOne(1, "redirect"),
	"10 pages, one by one": oneByOne(10),
	"5 large pages, one by one": oneByOne(5, "large"),
	"checkLinks, 30 links": async (_, checkLinks) => {
		const { links: checked } = await checkLinks(urls(30), {
			allowPrivateIPs: true,
			maxLinks: 30,
		});
		if (checked.some((link) => link.status !== "reachable"))
			throw new Error("A link was not reachable");
	},
};
const entries = {
	"platform fetch": [root.preview, links.checkLinks],
	"DNS-pinned": [node.preview, node.checkLinks],
};

const median = (values) =>
	values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];

console.log(`Simulated round trip: ${rtt} ms, median of ${runs} runs, HTTP`);
for (const [name, run] of Object.entries(scenarios)) {
	console.log(`\n${name}`);
	for (const [entry, functions] of Object.entries(entries)) {
		const times = [];
		const opened = [];
		for (let i = 0; i <= runs; i++) {
			// Start without idle connections, as for a host not seen before.
			server.closeAllConnections();
			await new Promise((done) => setTimeout(done, rtt * 2 + 20));
			connections = 0;
			const started = performance.now();
			await run(...functions);
			// The first run warms up the code and is not counted.
			if (i === 0) continue;
			times.push(performance.now() - started);
			opened.push(connections);
		}
		console.log(
			`  ${entry.padEnd(14)} ${median(times).toFixed(0).padStart(6)} ms  ${String(median(opened)).padStart(3)} connections`,
		);
	}
}
server.closeAllConnections();
server.close();
relay.close();
process.exit();
