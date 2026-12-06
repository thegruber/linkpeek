import { defineConfig } from "tsup";

function externalCorePlugin(targetPath: string) {
	return {
		name: "external-core",
		setup(build: {
			onResolve: (
				opts: { filter: RegExp },
				cb: () => { path: string; external: boolean },
			) => void;
		}) {
			build.onResolve({ filter: /^\.\/index\.js$/ }, () => ({
				path: targetPath,
				external: true,
			}));
		},
	};
}

export default defineConfig([
	{
		entry: ["src/index.ts"],
		format: ["esm", "cjs"],
		dts: true,
		clean: true,
		splitting: false,
		treeshake: true,
	},
	{
		entry: ["src/node.ts"],
		format: ["esm"],
		dts: true,
		clean: false,
		splitting: false,
		treeshake: true,
		tsconfig: "tsconfig.node.json",
		esbuildPlugins: [externalCorePlugin("./index.js")],
	},
	{
		entry: ["src/node.ts"],
		format: ["cjs"],
		dts: true,
		clean: false,
		splitting: false,
		treeshake: true,
		tsconfig: "tsconfig.node.json",
		esbuildPlugins: [externalCorePlugin("./index.cjs")],
	},
]);
