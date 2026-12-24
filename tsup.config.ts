import { defineConfig } from "tsup";

function externalSubpathPlugin(targets: Record<string, string>) {
	return {
		name: "external-subpath",
		setup(build: {
			onResolve: (
				opts: { filter: RegExp },
				cb: (args: {
					path: string;
				}) => { path: string; external: boolean } | undefined,
			) => void;
		}) {
			build.onResolve({ filter: /^\.\/(index|links|node)\.js$/ }, (args) => {
				const mapped = targets[args.path];
				return mapped ? { path: mapped, external: true } : undefined;
			});
		},
	};
}

export default defineConfig([
	{
		entry: ["src/index.ts"],
		format: ["esm"],
		dts: true,
		clean: false,
		splitting: false,
		treeshake: true,
	},
	{
		// htmlparser2 ships ESM only. Bundle it into the CommonJS build so
		// require("linkpeek") works where require(esm) is unavailable (Jest).
		entry: ["src/index.ts"],
		format: ["cjs"],
		dts: true,
		clean: false,
		splitting: false,
		treeshake: true,
		noExternal: ["htmlparser2"],
	},
	{
		entry: ["src/links.ts"],
		format: ["esm"],
		dts: true,
		clean: false,
		splitting: false,
		treeshake: true,
		esbuildPlugins: [externalSubpathPlugin({ "./index.js": "./index.js" })],
	},
	{
		entry: ["src/links.ts"],
		format: ["cjs"],
		dts: true,
		clean: false,
		splitting: false,
		treeshake: true,
		esbuildPlugins: [externalSubpathPlugin({ "./index.js": "./index.cjs" })],
	},
	{
		entry: ["src/node.ts"],
		format: ["esm"],
		dts: true,
		clean: false,
		splitting: false,
		treeshake: true,
		tsconfig: "tsconfig.node.json",
		esbuildPlugins: [
			externalSubpathPlugin({
				"./index.js": "./index.js",
				"./links.js": "./links.js",
			}),
		],
	},
	{
		entry: ["src/node.ts"],
		format: ["cjs"],
		dts: true,
		clean: false,
		splitting: false,
		treeshake: true,
		tsconfig: "tsconfig.node.json",
		esbuildPlugins: [
			externalSubpathPlugin({
				"./index.js": "./index.cjs",
				"./links.js": "./links.cjs",
			}),
		],
	},
	{
		// What `linkpeek` and `linkpeek/links` resolve to on Node.js: the portable
		// build next to it plus the DNS-pinned functions from the node build. The
		// types are the same, so package.json points at index.d.ts and links.d.ts.
		entry: ["src/index.node.ts", "src/links.node.ts"],
		format: ["esm"],
		dts: false,
		clean: false,
		splitting: false,
		treeshake: true,
		tsconfig: "tsconfig.node.json",
		esbuildPlugins: [
			externalSubpathPlugin({
				"./index.js": "./index.js",
				"./links.js": "./links.js",
				"./node.js": "./node.js",
			}),
		],
	},
	{
		entry: ["src/index.node.ts", "src/links.node.ts"],
		format: ["cjs"],
		dts: false,
		clean: false,
		splitting: false,
		treeshake: true,
		tsconfig: "tsconfig.node.json",
		esbuildPlugins: [
			externalSubpathPlugin({
				"./index.js": "./index.cjs",
				"./links.js": "./links.cjs",
				"./node.js": "./node.cjs",
			}),
		],
	},
	{
		// The `linkpeek` command (package.json "bin"). ESM only; reuses the
		// published node and index builds instead of bundling a second copy.
		entry: { cli: "src/bin.ts" },
		format: ["esm"],
		dts: false,
		clean: false,
		splitting: false,
		treeshake: true,
		tsconfig: "tsconfig.node.json",
		esbuildPlugins: [
			externalSubpathPlugin({
				"./index.js": "./index.js",
				"./links.js": "./links.js",
				"./node.js": "./node.js",
			}),
		],
	},
]);
