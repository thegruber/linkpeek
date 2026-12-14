import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const sbom = JSON.parse(
	execFileSync(
		"npm",
		["sbom", "--package-lock-only", "--omit=dev", "--sbom-format=cyclonedx"],
		{ encoding: "utf8" },
	),
);
// npm 11 uses the checkout directory name for the root component.
sbom.metadata.component.name = JSON.parse(
	readFileSync("package.json", "utf8"),
).name;
mkdirSync("output", { recursive: true });
writeFileSync("output/linkpeek.cdx.json", JSON.stringify(sbom, null, 2));
