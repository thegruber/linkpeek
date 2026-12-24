import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { parseArgs } from "node:util";
import { LinkpeekError, type PreviewOptions, presets } from "./index.js";
import {
	type CheckLinksOptions,
	extractLinks,
	type LinkCheckResult,
	type LinkCheckStatus,
} from "./links.js";
import { checkLinks, preview } from "./node.js";

/** Where the CLI reads input and writes output; injectable for tests. */
export interface CliIO {
	stdout: (text: string) => void;
	stderr: (text: string) => void;
	readStdin: () => Promise<string>;
	stdinIsTTY: boolean;
	/** Replaces the DNS-pinned fetch (tests only). */
	fetchImpl?: typeof globalThis.fetch;
}

const USAGE = `Usage:
  linkpeek <url> [--quality] [--timeout <ms>] [--allow-private-ips]
      Print link preview metadata for <url> as JSON.

  linkpeek check [files...] [--sources <file>] [--fetch unknown|all|never]
                 [--json] [--timeout <ms>] [--max-links <n>]
                 [--archive] [--domain-age] [--allow-private-ips]
      Check every link in Markdown or text files (or stdin). Exits with 1
      when a link is dead, a soft 404, or blocked (a private address, an
      invalid URL or suspected exfiltration).
      403, 429, 5xx, timeouts and pages one request can't confirm (app
      shells, a Reddit or X id under another owner) are unverifiable.
      Fetches at most 500 links per run unless --max-links says otherwise.
      --archive asks the Internet Archive whether a missing page ever existed.
      --domain-age flags domains registered less than 90 days ago.
      Both send data to other services: the missing URLs, or the domain names.

Private and internal addresses are blocked unless --allow-private-ips is set.
Docs: https://linkpeek.js.org
`;

const BROKEN: ReadonlySet<LinkCheckStatus> = new Set([
	"dead",
	"soft-404",
	"blocked",
]);

// C0/C1 controls, zero-width, bidi overrides and Unicode tag characters can
// reorder, hide or restyle text in a terminal. Checked by code point so the
// source never contains the characters themselves.
function isUnsafeCodePoint(cp: number): boolean {
	return (
		cp < 0x20 ||
		(cp >= 0x7f && cp <= 0x9f) ||
		(cp >= 0x200b && cp <= 0x200f) ||
		(cp >= 0x202a && cp <= 0x202e) ||
		(cp >= 0x2066 && cp <= 0x2069) ||
		(cp >= 0xe0000 && cp <= 0xe007f)
	);
}

/** Escapes unsafe characters as \uXXXX; JSON output stays valid JSON. */
function escapeUnsafe(text: string): string {
	let out = "";
	for (const char of text) {
		if (char === "\n" || !isUnsafeCodePoint(char.codePointAt(0) ?? 0)) {
			out += char;
			continue;
		}
		for (let index = 0; index < char.length; index++) {
			out += `\\u${char.charCodeAt(index).toString(16).padStart(4, "0")}`;
		}
	}
	return out;
}

/** For one-line plain-text output: unsafe characters are dropped. */
function plain(text: string): string {
	let out = "";
	for (const char of text) {
		if (!isUnsafeCodePoint(char.codePointAt(0) ?? 0)) out += char;
	}
	return out;
}

// The library caps fetches at 20 links for LLM answers; docs have more.
const CLI_MAX_LINKS = 500;

// Largest timer delay Node accepts; preview() rejects anything above it.
const MAX_INTEGER_FLAG = 2_147_483_647;

function parseInteger(
	flag: string,
	value: string | undefined,
	min: number,
): number | undefined {
	if (value === undefined) return undefined;
	const number = Number(value);
	if (!/^\d+$/.test(value) || number < min || number > MAX_INTEGER_FLAG) {
		throw new UsageError(
			`${flag} must be a whole number from ${min} to ${MAX_INTEGER_FLAG}, got "${value}"`,
		);
	}
	return number;
}

class UsageError extends Error {}

function version(): string {
	// Resolves to the package root from both src/ and dist/.
	const pkg = createRequire(import.meta.url)("../package.json") as {
		version: string;
	};
	return pkg.version;
}

async function runPreview(args: string[], io: CliIO): Promise<number> {
	const { values, positionals } = parseArgs({
		args,
		allowPositionals: true,
		options: {
			help: { type: "boolean", short: "h" },
			quality: { type: "boolean" },
			timeout: { type: "string" },
			"allow-private-ips": { type: "boolean" },
		},
	});
	if (values.help) {
		io.stdout(USAGE);
		return 0;
	}
	if (positionals.length !== 1) {
		throw new UsageError("Pass exactly one URL.");
	}
	const options: PreviewOptions = {
		...(values.quality ? presets.quality : {}),
		allowPrivateIPs: values["allow-private-ips"] === true,
	};
	const timeout = parseInteger("--timeout", values.timeout, 0);
	if (timeout !== undefined) options.timeout = timeout;
	if (io.fetchImpl) options.fetch = io.fetchImpl;

	try {
		const result = await preview(positionals[0] as string, options);
		io.stdout(`${escapeUnsafe(JSON.stringify(result, null, 2))}\n`);
		return 0;
	} catch (error) {
		if (error instanceof LinkpeekError) {
			io.stderr(`linkpeek: ${error.code}: ${plain(error.message)}\n`);
			return 1;
		}
		throw error;
	}
}

async function readInput(files: string[], io: CliIO): Promise<string[]> {
	if (files.length === 0 || (files.length === 1 && files[0] === "-")) {
		if (files.length === 0 && io.stdinIsTTY) {
			throw new UsageError("Pass a file, or pipe text into linkpeek check.");
		}
		return [await io.readStdin()];
	}
	return await Promise.all(files.map((file) => readFile(file, "utf8")));
}

function formatLink(link: LinkCheckResult): string {
	const details = [
		link.statusCode === null ? null : String(link.statusCode),
		link.errorCode,
		...link.signals,
		link.archiveUrl ? `archived: ${plain(link.archiveUrl)}` : null,
	].filter(Boolean);
	const suffix = details.length > 0 ? `  (${details.join(", ")})` : "";
	return `${link.status.padEnd(14)} ${plain(link.url)}${suffix}`;
}

async function runCheck(args: string[], io: CliIO): Promise<number> {
	const { values, positionals } = parseArgs({
		args,
		allowPositionals: true,
		options: {
			help: { type: "boolean", short: "h" },
			sources: { type: "string" },
			fetch: { type: "string" },
			json: { type: "boolean" },
			timeout: { type: "string" },
			"max-links": { type: "string" },
			archive: { type: "boolean" },
			"domain-age": { type: "boolean" },
			"allow-private-ips": { type: "boolean" },
		},
	});
	if (values.help) {
		io.stdout(USAGE);
		return 0;
	}
	const fetchMode = values.fetch ?? "unknown";
	if (fetchMode !== "unknown" && fetchMode !== "all" && fetchMode !== "never") {
		throw new UsageError(
			`--fetch must be unknown, all or never, got "${fetchMode}"`,
		);
	}
	const options: CheckLinksOptions = {
		fetch: fetchMode,
		allowPrivateIPs: values["allow-private-ips"] === true,
		checkArchive: values.archive === true,
		checkDomainAge: values["domain-age"] === true,
		maxLinks:
			parseInteger("--max-links", values["max-links"], 1) ?? CLI_MAX_LINKS,
	};
	const timeout = parseInteger("--timeout", values.timeout, 0);
	if (timeout !== undefined) options.timeout = timeout;
	if (io.fetchImpl) options.fetchImpl = io.fetchImpl;

	if (values.sources !== undefined) {
		const sourcesText = await readFile(values.sources, "utf8");
		options.sources = sourcesText
			.split(/\s+/)
			.filter((entry) => /^https?:\/\//i.test(entry));
	}
	// Extract per file so an unclosed code fence in one can't hide links in the next.
	const documents = await readInput(positionals, io);
	const urls = documents.flatMap((doc) =>
		extractLinks(doc).map((link) => link.url),
	);
	const { links, summary } = await checkLinks(urls, options);
	const broken = links.filter((link) => BROKEN.has(link.status)).length;

	if (values.json) {
		const compact = links.map(({ preview: _preview, ...link }) => link);
		io.stdout(
			`${escapeUnsafe(JSON.stringify({ links: compact, summary }, null, 2))}\n`,
		);
	} else {
		for (const link of links) io.stdout(`${formatLink(link)}\n`);
		const counts = Object.entries(summary)
			.filter(([, count]) => count > 0)
			.map(([status, count]) => `${count} ${status}`);
		io.stdout(
			`${links.length} link${links.length === 1 ? "" : "s"}${counts.length > 0 ? `: ${counts.join(", ")}` : ""}\n`,
		);
	}
	return broken > 0 ? 1 : 0;
}

/**
 * Run the `linkpeek` command line. Returns the process exit code:
 * 0 on success, 1 when a preview fails or `check` finds broken links,
 * 2 on usage errors.
 */
export async function runCli(
	argv: readonly string[],
	io: CliIO,
): Promise<number> {
	const [first, ...rest] = argv;
	try {
		if (
			first === undefined ||
			first === "--help" ||
			first === "-h" ||
			first === "help"
		) {
			(first === undefined ? io.stderr : io.stdout)(USAGE);
			return first === undefined ? 2 : 0;
		}
		if (first === "--version" || first === "-v") {
			io.stdout(`${version()}\n`);
			return 0;
		}
		if (first === "check") return await runCheck(rest, io);
		return await runPreview([...argv], io);
	} catch (error) {
		if (
			error instanceof UsageError ||
			(error as { code?: string })?.code?.startsWith("ERR_PARSE_ARGS")
		) {
			io.stderr(`linkpeek: ${(error as Error).message}\n\n${USAGE}`);
			return 2;
		}
		io.stderr(
			`linkpeek: ${plain(error instanceof Error ? error.message : String(error))}\n`,
		);
		return 2;
	}
}
