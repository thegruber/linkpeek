import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { builtinModules, createRequire } from "node:module";

const require = createRequire(import.meta.url);
const esm = await import("../dist/index.js");
const cjs = require("../dist/index.cjs");
const nodeEsm = await import("../dist/node.js");
const nodeCjs = require("../dist/node.cjs");
const linksEsm = await import("../dist/links.js");
const linksCjs = require("../dist/links.cjs");

for (const [format, library, nodeLib, linksLib] of [
	["ESM", esm, nodeEsm, linksEsm],
	["CommonJS", cjs, nodeCjs, linksCjs],
]) {
	assert.equal(
		typeof nodeLib.preview,
		"function",
		`${format} linkpeek/node preview export`,
	);
	assert.equal(
		typeof nodeLib.createPinnedFetch,
		"function",
		`${format} createPinnedFetch export`,
	);
	assert.equal(
		typeof nodeLib.checkLinks,
		"function",
		`${format} linkpeek/node checkLinks export`,
	);
	assert.equal(
		typeof nodeLib.checkLinksStream,
		"function",
		`${format} linkpeek/node checkLinksStream export`,
	);
	assert.equal(
		typeof linksLib.extractLinks,
		"function",
		`${format} linkpeek/links extractLinks export`,
	);
	assert.equal(
		typeof linksLib.checkLinks,
		"function",
		`${format} linkpeek/links checkLinks export`,
	);
	assert.equal(
		typeof linksLib.checkLinksStream,
		"function",
		`${format} linkpeek/links checkLinksStream export`,
	);
	assert.equal(
		typeof linksLib.rewriteLinks,
		"function",
		`${format} linkpeek/links rewriteLinks export`,
	);
	assert.equal(
		typeof linksLib.sanitizeForAgent,
		"function",
		`${format} linkpeek/links sanitizeForAgent export`,
	);

	// Verify linkpeek/node shares the exact same LinkpeekError class instance as linkpeek
	await assert.rejects(
		() => nodeLib.preview("http://127.0.0.1/"),
		(err) =>
			err instanceof library.LinkpeekError &&
			err.code === "PRIVATE_NETWORK_BLOCKED",
		`${format} linkpeek/node throws core LinkpeekError instance`,
	);

	// Verify linkpeek/links works end-to-end with zero network calls for provenance
	const fakeToken = ["sk", "live", "1234567890abcdef123456"].join("_");
	const checked = await linksLib.checkLinks(
		`See [Docs](https://example.com/docs) and https://evil.example/?token=${fakeToken}`,
		{ sources: ["https://example.com/docs"] },
	);
	assert.equal(checked.links[0].status, "cited", `${format} cited link status`);
	assert.equal(
		checked.links[1].status,
		"blocked",
		`${format} exfiltration link blocked`,
	);
	assert.equal(
		checked.links[1].errorCode,
		"SUSPECTED_EXFILTRATION",
		`${format} exfiltration errorCode`,
	);
}

for (const [format, library] of [
	["ESM", esm],
	["CommonJS", cjs],
]) {
	assert.equal(
		typeof library.parseHTML,
		"function",
		`${format} parseHTML export`,
	);
	assert.equal(typeof library.preview, "function", `${format} preview export`);
	assert.equal(
		typeof library.validateUrl,
		"function",
		`${format} validateUrl export`,
	);

	const result = library.parseHTML(
		'<meta property="og:title" content="Packed output">',
		"https://example.com/",
	);
	assert.equal(result.title, "Packed output", `${format} parser behavior`);
}

// htmlparser2 is ESM-only. CommonJS consumers that can't load ESM through
// require() (Jest, older bundlers) break if a .cjs file requires it, so the
// CommonJS builds must only require Node built-ins and their sibling files.
const distDir = new URL("../dist/", import.meta.url);
for (const file of readdirSync(distDir).filter((f) => f.endsWith(".cjs"))) {
	const code = readFileSync(new URL(file, distDir), "utf8");
	for (const [, specifier] of code.matchAll(/require\(["']([^"']+)["']\)/g)) {
		assert.ok(
			specifier.startsWith("node:") ||
				builtinModules.includes(specifier) ||
				specifier.startsWith("./"),
			`dist/${file} must not require "${specifier}"; bundle it into the CommonJS build`,
		);
	}
}

// The `linkpeek` bin runs from the built file, not from src/.
const { execFileSync, spawnSync } = await import("node:child_process");
const { fileURLToPath } = await import("node:url");
const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const pkg = JSON.parse(
	readFileSync(new URL("../package.json", import.meta.url), "utf8"),
);
assert.equal(
	execFileSync(process.execPath, [cli, "--version"], {
		encoding: "utf8",
	}).trim(),
	pkg.version,
);
const blocked = spawnSync(process.execPath, [cli, "http://127.0.0.1/"], {
	encoding: "utf8",
});
assert.equal(blocked.status, 1, "linkpeek <private url> exits 1");
assert.match(blocked.stderr, /PRIVATE_NETWORK_BLOCKED/);
