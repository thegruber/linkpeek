import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const esm = await import("../dist/index.js");
const cjs = require("../dist/index.cjs");
const nodeEsm = await import("../dist/node.js");
const nodeCjs = require("../dist/node.cjs");

for (const [format, library, nodeLib] of [
	["ESM", esm, nodeEsm],
	["CommonJS", cjs, nodeCjs],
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
	// Verify linkpeek/node shares the exact same LinkpeekError class instance as linkpeek
	await assert.rejects(
		() => nodeLib.preview("http://127.0.0.1/"),
		(err) =>
			err instanceof library.LinkpeekError &&
			err.code === "PRIVATE_NETWORK_BLOCKED",
		`${format} linkpeek/node throws core LinkpeekError instance`,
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
