import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type CliIO, runCli } from "../src/cli.js";

const pages: Record<string, { status: number; html: string }> = {
	"https://example.com/": {
		status: 200,
		html: "<title>Example \u001b[31mred\u001b[0m \u202Egnp.exe</title>",
	},
	"https://example.com/missing": { status: 404, html: "<title>Gone</title>" },
	"https://example.com/waf": { status: 403, html: "<title>Blocked</title>" },
};

const fetchImpl = (async (input: RequestInfo | URL) => {
	const url = input instanceof Request ? input.url : String(input);
	const page = pages[url] ??
		pages[url.split("?")[0]] ?? { status: 404, html: "" };
	return new Response(page.html, {
		status: page.status,
		headers: { "content-type": "text/html; charset=utf-8" },
	});
}) as typeof globalThis.fetch;

async function run(argv: string[], stdin = "", stdinIsTTY = false) {
	let stdout = "";
	let stderr = "";
	const io: CliIO = {
		stdout: (text) => {
			stdout += text;
		},
		stderr: (text) => {
			stderr += text;
		},
		readStdin: async () => stdin,
		stdinIsTTY,
		fetchImpl,
	};
	const code = await runCli(argv, io);
	return { code, stdout, stderr };
}

describe("linkpeek <url>", () => {
	it("prints the preview as JSON with terminal escapes neutralized", async () => {
		const { code, stdout } = await run(["https://example.com/"]);
		expect(code).toBe(0);
		expect(stdout).not.toContain("\u001b");
		expect(stdout).not.toContain("\u202E");
		const result = JSON.parse(stdout);
		expect(result.title).toBe("Example \u001b[31mred\u001b[0m \u202Egnp.exe");
		expect(result.statusCode).toBe(200);
	});

	it("refuses private addresses unless --allow-private-ips is set", async () => {
		const blocked = await run(["http://169.254.169.254/latest/meta-data/"]);
		expect(blocked.code).toBe(1);
		expect(blocked.stderr).toContain("PRIVATE_NETWORK_BLOCKED");
		expect(blocked.stdout).toBe("");
	});

	it("rejects bad usage with exit code 2", async () => {
		expect((await run([])).code).toBe(2);
		expect((await run(["https://a.test", "https://b.test"])).code).toBe(2);
		expect((await run(["https://a.test", "--timeout", "soon"])).code).toBe(2);
		expect((await run(["--nope"])).code).toBe(2);
	});

	it("prints help and the package version", async () => {
		expect((await run(["--help"])).stdout).toContain("linkpeek check");
		expect((await run(["--version"])).stdout).toMatch(/^\d+\.\d+\.\d+/);
	});
});

describe("linkpeek check", () => {
	const answer = [
		"Docs: [cited](https://example.com/docs), [ok](https://example.com/)",
		"Gone: https://example.com/missing and https://example.com/waf",
	].join("\n");

	it("exits 1 for dead links but not for unverifiable ones", async () => {
		const dir = await mkdtemp(join(tmpdir(), "linkpeek-cli-"));
		const sources = join(dir, "sources.txt");
		await writeFile(sources, "https://example.com/docs\nnot-a-url\n");

		const { code, stdout } = await run(["check", "--sources", sources], answer);
		expect(code).toBe(1);
		expect(stdout).toMatch(/^cited\s+https:\/\/example\.com\/docs$/m);
		expect(stdout).toMatch(
			/^reachable\s+https:\/\/example\.com\/\s+\(200, invisible-unicode\)$/m,
		);
		expect(stdout).toMatch(
			/^dead\s+https:\/\/example\.com\/missing\s+\(404\)$/m,
		);
		expect(stdout).toMatch(/^unverifiable\s+https:\/\/example\.com\/waf/m);
		expect(stdout).toContain(
			"4 links: 1 cited, 1 reachable, 1 dead, 1 unverifiable",
		);

		const clean = await run(["check"], "Only https://example.com/waf here");
		expect(clean.code).toBe(0);

		const capped = await run(["check", "--max-links", "1"], answer);
		expect(capped.stdout).toContain("max-links-exceeded");
	});

	it("reads several files and prints JSON without the full previews", async () => {
		const dir = await mkdtemp(join(tmpdir(), "linkpeek-cli-"));
		const stray = join(dir, "stray.txt");
		const file = join(dir, "answer.md");
		// The stray backtick must not pair with one in the next file and hide its links.
		await writeFile(stray, "a stray ` backtick");
		await writeFile(file, `${answer}\nand \`code\``);

		const { code, stdout } = await run([
			"check",
			stray,
			file,
			"--json",
			"--fetch",
			"never",
		]);
		expect(code).toBe(0);
		const { links, summary } = JSON.parse(stdout);
		expect(summary["not-in-sources"]).toBe(4);
		expect(links[0]).not.toHaveProperty("preview");
	});

	it("prints what --archive and --domain-age find without failing on a new domain", async () => {
		pages["https://web.archive.org/cdx/search/cdx"] = {
			status: 200,
			html: '[["timestamp"],["20200102030405"]]',
		};
		pages["https://data.iana.org/rdap/dns.json"] = {
			status: 200,
			html: '{"services":[[["com"],["https://registry.test/"]]]}',
		};
		pages["https://registry.test/domain/example.com"] = {
			status: 200,
			html: JSON.stringify({
				events: [
					{ eventAction: "registration", eventDate: new Date().toISOString() },
				],
			}),
		};
		const flags = ["check", "--archive", "--domain-age"];

		const missing = await run(flags, "https://example.com/missing");
		expect(missing.code).toBe(1);
		expect(missing.stdout).toContain(
			"(404, new-domain, archived: https://web.archive.org/web/20200102030405/https://example.com/missing)",
		);
		expect((await run(flags, "https://example.com/")).code).toBe(0);
	});

	it("validates input and flags before reading anything", async () => {
		expect((await run(["check"], "", true)).code).toBe(2);
		expect((await run(["check", "--help"], "", true)).code).toBe(0);
		expect((await run(["check", "--fetch", "sometimes"], "x")).code).toBe(2);
		expect((await run(["check", "--timeout", ""], "x")).code).toBe(2);
		expect((await run(["check", "--timeout", "3000000000"], "x")).code).toBe(2);
		expect((await run(["check", "--max-links", "0"], "", true)).code).toBe(2);
		expect((await run(["check", "/no/such/file.md"])).code).toBe(2);
	});
});
