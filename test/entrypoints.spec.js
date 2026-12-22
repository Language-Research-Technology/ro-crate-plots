import { strict as assert } from "assert";
import fs from "fs";
import path from "path";
import { builtinModules } from "module";
import * as main from "../index.js";
import * as node from "../node.js";

// Packages and modules that must never be reached from index.js, because it
// also runs in the browser
const NOT_IN_BROWSER = ["nunjucks", "@napi-rs/canvas"];
const NODE_ONLY_MODULES = ["lib/mapplots.js", "lib/render.js", "lib/readfiles.js"];

// What a module imports statically: the specifiers of its `import … from`,
// `export … from` and bare `import "…"` statements.
function importsOf(file) {
  const source = fs.readFileSync(file, "utf8");
  const specifiers = [];
  for (const match of source.matchAll(/^\s*(?:import|export)\b[^;]*?["']([^"']+)["']/gm)) {
    specifiers.push(match[1]);
  }
  return specifiers;
}

// Every module and package reached from a file by following its relative
// imports.
function reachableFrom(entry) {
  const modules = new Set();
  const packages = new Set();
  const toVisit = [path.resolve(entry)];

  while (toVisit.length > 0) {
    const file = toVisit.pop();
    if (modules.has(file)) {
      continue;
    }
    modules.add(file);

    for (const specifier of importsOf(file)) {
      if (specifier.startsWith(".")) {
        toVisit.push(path.resolve(path.dirname(file), specifier));
      } else {
        packages.add(specifier);
      }
    }
  }

  const relative = [...modules].map((file) => path.relative(process.cwd(), file));
  return { modules: relative, packages: [...packages] };
}

describe("entry points", () => {
  it("index.js exports the browser-safe API", () => {
    assert.deepEqual(Object.keys(main).sort(), [
      "barPlotCount", "barPlotPercent", "boxPlot", "histogramPlot",
      "plotHtml", "plotLabel", "plotScripts", "preparePlots", "scatterPlot", "specFileList",
      "validatePlotsConfig",
    ]);
  });

  it("node.js exports the Node-only API", () => {
    assert.deepEqual(Object.keys(node).sort(), ["readDatasetFiles", "renderTemplate"]);
  });

  it("index.js reaches no Node-only module or package", () => {
    const { modules, packages } = reachableFrom("index.js");

    for (const module of NODE_ONLY_MODULES) {
      assert.ok(!modules.includes(module), `index.js reaches ${module}`);
    }
    for (const name of packages) {
      const isBuiltin = name.startsWith("node:") || builtinModules.includes(name);
      assert.ok(!isBuiltin, `index.js reaches the Node module "${name}"`);
      assert.ok(!NOT_IN_BROWSER.includes(name), `index.js reaches "${name}"`);
    }
  });

  it("finds the imports it checks (a guard for the check itself)", () => {
    const { packages } = reachableFrom("node.js");
    assert.ok(packages.includes("nunjucks"));
    assert.ok(packages.includes("fs") || packages.includes("node:fs/promises"));
  });
});
