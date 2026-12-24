// `npm audit` can't tell a user about an advisory in code that is bundled into
// linkpeek, so any advisory for a bundled package, whatever its severity, fails
// the build here and needs a new release. Needs a build.
import { spawnSync } from "node:child_process";
import { bundledPackages } from "./bundled-packages.mjs";

// npm audit exits with 1 when it finds something, so read its output instead.
const { stdout } = spawnSync("npm", ["audit", "--json"], { encoding: "utf8" });
const { vulnerabilities } = JSON.parse(stdout);
if (!vulnerabilities) throw new Error(`npm audit failed: ${stdout}`);

const bundled = bundledPackages();
const advisories = bundled.flatMap(({ name, version }) =>
	(vulnerabilities[name]?.via ?? [])
		// A string names another package this one depends on.
		.filter((via) => typeof via === "object")
		.map(
			(via) => `${name} ${version}: ${via.severity}, ${via.title} ${via.url}`,
		),
);
if (advisories.length > 0) {
	console.error(`Advisories in bundled code:\n${advisories.join("\n")}`);
	process.exit(1);
}
console.log(
	`No advisories in bundled code (${bundled.map(({ name, version }) => `${name} ${version}`).join(", ")})`,
);
