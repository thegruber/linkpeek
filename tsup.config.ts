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
			build.onResolve({ filter: /^\.\/(index|links)\.js$/ }, (args) => {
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
]);
