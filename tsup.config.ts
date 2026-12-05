import { defineConfig } from "tsup";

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
		format: ["esm", "cjs"],
		dts: true,
		clean: false,
		splitting: false,
		treeshake: true,
		tsconfig: "tsconfig.node.json",
	},
]);
