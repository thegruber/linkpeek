import { readdirSync, readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);

/**
 * The npm packages whose code is part of `dist/`, read from the path comments
 * esbuild leaves in the output. Packages that are only installed, such as the
 * parts of htmlparser2 linkpeek never imports, are not listed. Needs a build.
 */
export function bundledPackages() {
	const dist = new URL("dist/", root);
	const paths = new Set();
	for (const file of readdirSync(dist).filter((f) => /\.c?js$/.test(f))) {
		const code = readFileSync(new URL(file, dist), "utf8");
		for (const [, path] of code.matchAll(
			/^\/\/ ((?:node_modules\/(?:@[^/\n]+\/)?[^/\n]+\/)+)/gm,
		))
			paths.add(path);
	}
	return [...paths]
		.map((path) => {
			const dir = new URL(path, root);
			const { name, version, license } = JSON.parse(
				readFileSync(new URL("package.json", dir), "utf8"),
			);
			const licenseText = readFileSync(new URL("LICENSE", dir), "utf8").trim();
			return { name, version, license, licenseText };
		})
		.sort((a, b) => a.name.localeCompare(b.name));
}
