import { strict as assert } from "assert";
import fs from "fs";
import os from "os";
import path from "path";
import { renderTemplate } from "../lib/render.js";

const CSV = "name,language\nAda,English\nLin,Mandarin\nKim,Mandarin\n";

// A config using a CSV file, a table supplied by the caller, and a missing file
const CONFIG = {
  globalConfig: { actions: false },
  datasets: {
    people: { path: "people.csv" },
    staff: { table: "Staff" },
    missing: { path: "nowhere.csv" },
  },
  plotList: [
    { id: "languages", title: "Languages <b>bold</b>", dataset: { name: "people" },
      specRecipe: { plotFunction: "barPlotCount", args: { xVar: "language", colorVar: "nope" } } },
    { title: "Staff", plotCardSpan: 2, dataset: { name: "staff" }, config: { actions: true },
      specRecipe: { plotFunction: "barPlotCount", args: { xVar: "role" } } },
    { title: "Broken", dataset: { name: "missing" },
      specRecipe: { plotFunction: "barPlotCount", args: { xVar: "language" } } },
  ],
};

describe("renderTemplate", () => {
  let dir;
  let configFile;
  let page;
  let result;

  // Render once, into a fresh temporary directory
  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "ro-crate-plots-"));
    configFile = path.join(dir, "plots.json");
    fs.writeFileSync(configFile, JSON.stringify(CONFIG, null, 2));
    fs.writeFileSync(path.join(dir, "people.csv"), CSV);

    result = await renderTemplate({
      configFile,
      outputHTML: path.join(dir, "out.html"),
      data: { staff: [{ role: "Lecturer" }, { role: "Tutor" }] },
      dumpSpecs: path.join(dir, "specs"),
      vega: "cdn",
      columnWidth: 300,
    });
    page = fs.readFileSync(path.join(dir, "out.html"), "utf8");
  });

  after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("never changes the config file", () => {
    assert.equal(fs.readFileSync(configFile, "utf8"), JSON.stringify(CONFIG, null, 2));
  });

  it("returns the plots and dataset problems", () => {
    assert.equal(result.plots.length, 3);
    assert.deepEqual(result.problems.map((problem) => problem.name), ["missing"]);
  });

  it("makes a card per plot, with its id, span and escaped title", () => {
    assert.match(page, /<div class="card span-1" id="languages">/);
    assert.match(page, /<div class="card span-2">/);
    assert.match(page, /<h3>Languages &lt;b&gt;bold&lt;\/b&gt;<\/h3>/);
    assert.equal(page.match(/<div class="ro-crate-plot">/g).length, 2);
  });

  it("shows a plot's error and warnings in its card", () => {
    assert.match(page, /<p class="plot-error">Plot 3: dataset &quot;missing&quot;: file &quot;nowhere\.csv&quot; was not found<\/p>/);
    assert.match(page, /<li>field &quot;nope&quot; is not in dataset &quot;people&quot;<\/li>/);
  });

  it("draws plots span × columnWidth wide, less the menu", () => {
    const widths = [...page.matchAll(/<svg style="[^"]*" [^>]* width="(\d+)"/g)].map((m) => m[1]);
    assert.deepEqual(widths, ["300", String(2 * 300 - 38)]);
    assert.match(page, /grid-template-columns: repeat\(3, 340px\)/);
  });

  it("includes the scripts once, at the end of the body", () => {
    assert.equal(page.match(/<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/vega@/g).length, 1);
    assert.match(page, /\(function plotsClient\(\) \{[\s\S]*<\/script>\s*<\/body>/);
  });

  it("writes each plot's spec, without data, to the dumpSpecs folder", () => {
    // Plot 3's dataset is missing, but its spec is built from the config alone
    assert.deepEqual(fs.readdirSync(path.join(dir, "specs")).sort(),
                     ["languages.json", "plot-2.json", "plot-3.json"]);
    const spec = JSON.parse(fs.readFileSync(path.join(dir, "specs", "languages.json"), "utf8"));
    assert.equal(spec.data.name, "people");
    assert.equal(spec.data.values, undefined);
  });
});
