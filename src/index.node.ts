/**
 * What `import "linkpeek"` loads on Node.js (the "node" condition in
 * package.json). Same exports as `index.ts`, but `preview()` pins every
 * connection to an address that was checked first.
 */
export * from "./index.js";
// An explicit export wins over the one from `export *`.
export { preview } from "./node.js";
