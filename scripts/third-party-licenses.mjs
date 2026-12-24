// Runs at the end of `npm run build`: the bundled packages' licenses ask for
// their notice in every copy, so it ships next to the code.
import { writeFileSync } from "node:fs";
import { bundledPackages } from "./bundled-packages.mjs";

const sections = bundledPackages().map(
	({ name, version, license, licenseText }) =>
		`${name} ${version} (${license})\n\n${licenseText}\n`,
);
writeFileSync(
	new URL("../dist/THIRD-PARTY-LICENSES.txt", import.meta.url),
	`linkpeek includes code from these packages:\n\n${sections.join(`\n${"-".repeat(72)}\n\n`)}`,
);
