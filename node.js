/**
 * @fileoverview The Node-only entry point of ro-crate-plots
 * (`ro-crate-plots/node`): reading dataset files from disk, and the
 * standalone dashboard. Everything that also runs in the browser is in
 * `index.js`.
 */

export { readDatasetFiles } from "./lib/readfiles.js";
export { renderTemplate } from "./lib/render.js";
