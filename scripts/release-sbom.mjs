import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { bundledPackages } from "./bundled-packages.mjs";

const sbom = JSON.parse(
	execFileSync(
		"npm",
		["sbom", "--package-lock-only", "--sbom-format=cyclonedx"],
		{ encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
	),
);
// npm 11 uses the checkout directory name for the root component.
sbom.metadata.component.name = JSON.parse(
	readFileSync("package.json", "utf8"),
).name;

// linkpeek has no runtime dependencies. What ships is the code bundled into
// dist/, which npm only knows as development dependencies.
const root = sbom.metadata.component["bom-ref"];
const bundled = new Set(
	bundledPackages().map(({ name, version }) => `${name}@${version}`),
);
sbom.components = sbom.components
	.filter((component) => bundled.has(component["bom-ref"]))
	.map((component) => ({
		...component,
		scope: "required",
		properties: component.properties?.filter(
			({ name }) => name !== "cdx:npm:package:development",
		),
	}));
if (sbom.components.length !== bundled.size)
	throw new Error(`SBOM misses one of: ${[...bundled].join(", ")}`);
sbom.dependencies = sbom.dependencies
	.filter(({ ref }) => ref === root || bundled.has(ref))
	.map(({ ref, dependsOn = [] }) => ({
		ref,
		dependsOn: dependsOn.filter((dependency) => bundled.has(dependency)),
	}));

mkdirSync("output", { recursive: true });
writeFileSync("output/linkpeek.cdx.json", JSON.stringify(sbom, null, 2));
