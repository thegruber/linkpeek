/**
 * What `import "linkpeek/links"` loads on Node.js (the "node" condition in
 * package.json). Same exports as `links.ts`, but links are fetched with the
 * DNS-pinned `preview()`.
 */
export * from "./links.js";
// An explicit export wins over the one from `export *`.
export { checkLinks, checkLinksStream } from "./node.js";
