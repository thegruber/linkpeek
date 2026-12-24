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

// What an app gets from `import "linkpeek"` depends on the runtime: Node.js gets
// the DNS-pinned build, every other runtime the one without Node built-ins.
const { execFileSync, spawnSync } = await import("node:child_process");
const { default: dns } = await import("node:dns/promises");
const { syncBuiltinESMExports } = await import("node:module");
const { createServer } = await import("node:http");

const root = new URL("..", import.meta.url);
const packageEntries = ["linkpeek", "linkpeek/links"];
function resolveEntries(...conditions) {
	const code = `const { createRequire } = await import("node:module");
		const require = createRequire(process.cwd() + "/");
		const file = (path) => path.replace(/^.*[\\/]dist[\\/]/, "");
		console.log(${JSON.stringify(packageEntries)}
			.flatMap((id) => [import.meta.resolve(id), require.resolve(id)])
			.map(file).join(" "));`;
	return execFileSync(
		process.execPath,
		[
			...conditions.map((name) => `--conditions=${name}`),
			"--input-type=module",
			"-e",
			code,
		],
		{ cwd: root, encoding: "utf8" },
	).trim();
}
assert.equal(
	resolveEntries(),
	"index.node.js index.node.cjs links.node.js links.node.cjs",
	"Node.js resolves to the DNS-pinned builds",
);
// Some bundlers add "node" next to the target runtime, so these must win over it.
for (const runtime of [
	"workerd",
	"edge-light",
	"worker",
	"browser",
	"bun",
	"deno",
])
	assert.equal(
		resolveEntries(runtime),
		"index.js index.cjs links.js links.cjs",
		`${runtime} resolves to the portable builds`,
	);

let internalRequests = 0;
const internal = createServer((_request, response) => {
	internalRequests++;
	response.setHeader("content-type", "text/html");
	response.end("<title>Internal</title>");
});
await new Promise((resolve) => internal.listen(0, "127.0.0.1", resolve));
const { port } = internal.address();
const realLookup = dns.lookup;
dns.lookup = async () => [{ address: "127.0.0.1", family: 4 }];
syncBuiltinESMExports();
try {
	const target = `http://public.example:${port}/`;
	for (const [format, load] of [
		["ESM", (id) => import(id)],
		["CommonJS", async (id) => require(id)],
	]) {
		const main = await load("linkpeek");
		const links = await load("linkpeek/links");
		const portable = await load(
			format === "ESM" ? "../dist/index.js" : "../dist/index.cjs",
		);
		assert.deepEqual(
			Object.keys(main).sort(),
			Object.keys(portable).sort(),
			`${format} linkpeek has the same exports on every runtime`,
		);
		assert.equal(main.LinkpeekError, portable.LinkpeekError);

		await assert.rejects(
			() => main.preview(target),
			(error) =>
				error instanceof main.LinkpeekError &&
				error.code === "PRIVATE_NETWORK_BLOCKED",
			`${format} linkpeek refuses a public name with a private address`,
		);
		const { links: checked } = await links.checkLinks([target]);
		assert.equal(
			checked[0].errorCode,
			"PRIVATE_NETWORK_BLOCKED",
			`${format} linkpeek/links refuses it too`,
		);
		assert.equal(internalRequests, 0, `${format} opened no connection`);

		// The documented ways out keep working.
		const opened = await main.preview(target, { allowPrivateIPs: true });
		assert.equal(opened.title, "Internal", `${format} allowPrivateIPs`);
		internalRequests = 0;
		const platformFetch = async () =>
			new Response("<title>Platform</title>", {
				headers: { "content-type": "text/html" },
			});
		const own = await main.preview(target, { fetch: platformFetch });
		assert.equal(own.title, "Platform", `${format} own fetch`);
	}
} finally {
	dns.lookup = realLookup;
	syncBuiltinESMExports();
	internal.closeAllConnections();
	internal.close();
}

// linkpeek installs nothing else: htmlparser2 is bundled at build time, so a
// published file may only load Node built-ins and its sibling files. The
// portable builds must not load Node built-ins either.
const distDir = new URL("../dist/", import.meta.url);
const portableBuild = /^(index|links)\.c?js$/;
for (const file of readdirSync(distDir).filter((f) => /\.c?js$/.test(f))) {
	const code = readFileSync(new URL(file, distDir), "utf8");
	const loads = file.endsWith(".cjs")
		? /\brequire\(["']([^"']+)["']\)/g
		: /^(?:import|export)\b[^;]*?["']([^"']+)["'];|\bimport\(["']([^"']+)["']\)/gm;
	for (const [, first, second] of code.matchAll(loads)) {
		const specifier = first ?? second;
		const builtin =
			specifier.startsWith("node:") || builtinModules.includes(specifier);
		assert.ok(
			specifier.startsWith("./") || (builtin && !portableBuild.test(file)),
			`dist/${file} must not load "${specifier}"`,
		);
	}
}

// The `linkpeek` bin runs from the built file, not from src/.
const { fileURLToPath } = await import("node:url");
const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const pkg = JSON.parse(
	readFileSync(new URL("../package.json", import.meta.url), "utf8"),
);
assert.deepEqual(
	{ ...pkg.dependencies, ...pkg.peerDependencies, ...pkg.optionalDependencies },
	{},
	"linkpeek has no runtime dependencies",
);

// The licenses of the bundled packages ask for their notice in every copy.
const { bundledPackages } = await import("../scripts/bundled-packages.mjs");
const bundled = bundledPackages();
assert.ok(
	bundled.some(({ name }) => name === "htmlparser2"),
	"htmlparser2 is part of the build",
);
// JSR gets the source, which loads htmlparser2 from npm.
const jsr = JSON.parse(
	readFileSync(new URL("../jsr.json", import.meta.url), "utf8"),
);
assert.equal(
	jsr.imports.htmlparser2,
	`npm:htmlparser2@${pkg.devDependencies.htmlparser2}`,
	"jsr.json and package.json ask for the same htmlparser2",
);
const notices = readFileSync(
	new URL("THIRD-PARTY-LICENSES.txt", distDir),
	"utf8",
);
for (const { name, version, licenseText } of bundled) {
	assert.ok(
		notices.includes(`${name} ${version}`) && notices.includes(licenseText),
		`dist/THIRD-PARTY-LICENSES.txt covers ${name} ${version}`,
	);
}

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
