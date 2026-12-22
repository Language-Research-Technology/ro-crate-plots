import { strict as assert } from "assert";
import { collectDatasets, renderSvg, preparePlots } from "../lib/prepareplots.js";
import { readDatasetFiles } from "../lib/readfiles.js";
import {
  barPlotCount, barPlotPercent, boxPlot, histogramPlot, scatterPlot,
} from "../lib/plots.js";

// A config with one plot per dataset, so every dataset is referenced.
// `datasets` is grouped, as in a config.
function configWith(datasets) {
  const names = Object.values(datasets).flatMap((group) => Object.keys(group));
  return {
    datasets,
    plotList: names.map((name) => ({
      dataset: { name },
      specRecipe: { plotFunction: "barPlotCount", args: {} },
    })),
  };
}

// Collects a single dataset named "d" from a group and returns
// { data, problem }.
function collectOne(group, source, supplied) {
  const config = configWith({ [group]: { d: source } });
  const { datasets, problems } = collectDatasets(config, supplied);
  return { data: datasets.d, problem: problems[0]?.message };
}

describe("collectDatasets", () => {
  describe("values datasets", () => {
    it("returns the rows from the config", () => {
      const rows = [{ group: "A", n: 3 }];
      const { data, problem } = collectOne("values", rows);
      assert.equal(problem, undefined);
      assert.equal(data, rows);
    });

    it("reports rows that are not objects", () => {
      const { problem } = collectOne("values", [{ a: 1 }, "b"]);
      assert.match(problem, /'values' row 2 is not an object/);
    });
  });

  describe("memory and files datasets", () => {
    it("returns the rows passed in under the name or path the config gives", () => {
      const rows = [{ a: 1 }, { a: 2 }];
      const fromMemory = collectOne("memory", "T", { memory: { T: rows } });
      assert.equal(fromMemory.problem, undefined);
      assert.equal(fromMemory.data, rows);

      const fromFile = collectOne("files", "d.csv", { files: { "d.csv": rows } });
      assert.equal(fromFile.problem, undefined);
      assert.equal(fromFile.data, rows);
    });

    it("doesn't take rows passed in under the dataset's name", () => {
      const rows = [{ a: 1 }];
      assert.match(collectOne("memory", "T", { memory: { d: rows } }).problem,
                   /no rows were passed in 'memory' under "T"/);
      assert.match(collectOne("files", "d.csv", { files: { d: rows } }).problem,
                   /no rows were passed in 'files' under "d\.csv"/);
    });

    it("doesn't mix up memory and files", () => {
      const rows = [{ a: 1 }];
      const { problem } = collectOne("memory", "T", {
        files: { T: rows },
        problems: { files: { T: "a file problem" } },
      });
      assert.match(problem, /no rows were passed in 'memory' under "T"/);
    });

    it("gives datasets that name the same rows the same rows", () => {
      const rows = [{ a: 1 }];
      const config = configWith({ memory: { first: "T", second: "T" } });
      const { datasets, problems } = collectDatasets(config, { memory: { T: rows } });
      assert.deepEqual(problems, []);
      assert.equal(datasets.first, rows);
      assert.equal(datasets.second, rows);
    });

    it("reports the caller's own problem, passed in under the name or path", () => {
      const config = configWith({ files: { d: "d.csv" }, memory: { m: "T" } });
      const supplied = {
        files: { "d.csv": 'file "d.csv" was not found', "unused.csv": "ignored" },
        memory: { T: "roctable failed" },
      };
      const { problems } = collectDatasets(config, { problems: supplied });
      assert.deepEqual(problems, [
        { name: "d", message: 'file "d.csv" was not found' },
        { name: "m", message: "roctable failed" },
      ]);
    });

    it("reports rows that are not an array of row objects", () => {
      assert.match(collectOne("memory", "T", { memory: { T: { a: [1] } } }).problem,
                   /the rows passed in 'memory' under "T" must be an array of rows/);
      assert.match(collectOne("files", "d.csv", { files: { "d.csv": [1] } }).problem,
                   /the rows passed in 'files' under "d\.csv" row 1 is not an object/);
    });
  });

  describe("which datasets are collected", () => {
    it("collects only datasets referenced by some plot, each once", () => {
      const config = configWith({ values: { used: [{ a: 1 }] } });
      config.datasets.memory = { unused: "T" };
      config.plotList.push({ dataset: { name: "used" }, customSpec: { mark: "bar" } });

      const { datasets, problems } = collectDatasets(config);
      assert.deepEqual(Object.keys(datasets), ["used"]);
      assert.deepEqual(problems, []);
    });

    it("collects the good datasets when others fail", () => {
      const config = configWith({
        values: { good: [{ a: 1 }] },
        memory: { missing: "T" },
        files: { alsoGood: "ok.csv" },
      });
      const { datasets, problems } = collectDatasets(config, {
        files: { "ok.csv": [{ a: 1 }] },
      });

      assert.deepEqual(Object.keys(datasets).sort(), ["alsoGood", "good"]);
      assert.deepEqual(problems.map((p) => p.name), ["missing"]);
    });

    it("returns nothing for a config with no plots", () => {
      const result = collectDatasets({ datasets: { values: { d: [] } }, plotList: [] });
      assert.deepEqual(result, { datasets: {}, problems: [] });
    });
  });
});

const people = [
  { name: "Ada", language: "English", year: "1815" },
  { name: "Lin", language: "Mandarin", year: "1990" },
  { name: "Kim", language: "Mandarin", year: "1991" },
];

// The opening <svg …> tag of an SVG.
function svgTag(svg) {
  return svg.match(/^<svg[^>]*>/)[0];
}

const vegaSpec = {
  $schema: "https://vega.github.io/schema/vega/v6.json",
  width: 200,
  height: 100,
  data: [{ name: "people", values: people }],
  scales: [{
    name: "x", type: "band", range: "width",
    domain: { data: "people", field: "name" },
  }],
  marks: [{
    type: "rect",
    from: { data: "people" },
    encode: { enter: {
      x: { scale: "x", field: "name" }, width: { scale: "x", band: 1 },
      y: { value: 0 }, y2: { value: 100 },
    } },
  }],
};

describe("renderSvg", () => {
  let info;
  before(() => {   // the bar builders report their stackBars choice
    info = console.info;
    console.info = () => {};
  });
  after(() => {
    console.info = info;
  });

  const specs = {
    barPlotCount: () => barPlotCount({ data: people, xVar: "language" }),
    barPlotPercent: () => barPlotPercent({ data: people, xVar: "language", colorVar: "name" }),
    scatterPlot: () => scatterPlot({ data: people, xVar: "year", yVar: "year" }),
    histogramPlot: () => histogramPlot({ data: people, xVar: "year", xType: "quantitative" }),
    boxPlot: () => boxPlot({ data: people, xVar: "language", yVar: "year", yType: "quantitative" }),
  };
  for (const [name, makeTestSpec] of Object.entries(specs)) {
    it(`renders a ${name} spec`, async () => {
      const svg = await renderSvg(makeTestSpec());
      assert.match(svg, /^<svg[^>]*>/);
      assert.match(svg, /<\/svg>$/);
    });
  }

  it("renders a Vega spec", async () => {
    const svg = await renderSvg(vegaSpec);
    assert.match(svgTag(svg), /width="200" height="100"/);
  });

  it("gives a fixed size where the spec asks for its container's size", async () => {
    const svg = await renderSvg(specs.barPlotCount());
    assert.match(svgTag(svg), /width="400" height="300" viewBox="0 0 400 300"/);
  });

  it("uses the given width where the spec asks for its container's width", async () => {
    const svg = await renderSvg(specs.barPlotCount(), 762);
    assert.match(svgTag(svg), /width="762" height="300"/);
  });

  it("keeps a size set in the spec", async () => {
    const spec = specs.barPlotCount();
    spec.width = 300;
    spec.height = 200;
    assert.match(svgTag(await renderSvg(spec)), /width="300" height="200"/);
  });

  it("does not change the spec", async () => {
    const spec = specs.barPlotCount();
    const before = structuredClone(spec);
    await renderSvg(spec);
    assert.deepEqual(spec, before);
  });

  it("throws on a spec it can't render", async () => {
    await assert.rejects(renderSvg({ mark: "no-such-mark" }), Error);
    await assert.rejects(renderSvg({ ...vegaSpec, marks: [{ type: "no-such-mark" }] }), Error);
  });
});

describe("preparePlots", () => {
  let info;
  before(() => {   // the bar builders report their stackBars choice
    info = console.info;
    console.info = () => {};
  });
  after(() => {
    console.info = info;
  });

  const bar = (xVar) => ({ specRecipe: { plotFunction: "barPlotCount", args: { xVar } } });

  const config = {
    datasets: {
      files: { fromFile: "people.csv" },
      memory: { fromMemory: "people", missing: "nowhere" },
      values: { inline: people },
    },
    plotList: [
      { id: "by-language", dataset: { name: "fromFile" }, ...bar("language") },
      { id: "by-name", dataset: { name: "fromFile" }, ...bar("name") },
      { dataset: { name: "fromMemory" }, ...bar("year") },
      { dataset: { name: "inline" }, ...bar("language") },
      { dataset: { name: "missing" }, ...bar("language") },
    ],
  };
  const files = { "people.csv": people };
  const memory = { people };

  it("prepares a spec and an SVG for each plot, in plotList order", async () => {
    const { plots } = await preparePlots(config, { memory, files });
    assert.deepEqual(plots.map((plot) => plot.label), [
      'Plot 1 ("by-language")', 'Plot 2 ("by-name")', "Plot 3", "Plot 4", "Plot 5",
    ]);
    for (const plot of plots.slice(0, 4)) {
      assert.equal(plot.error, null, plot.label);
      assert.match(plot.svg, /^<svg/, plot.label);
    }
  });

  it("embeds in each spec only the columns its plot uses", async () => {
    const { plots } = await preparePlots(config, { memory, files });
    assert.deepEqual(Object.keys(plots[0].spec.data.values[0]), ["language"]);
    assert.deepEqual(Object.keys(plots[1].spec.data.values[0]), ["name"]);
  });

  it("reports a dataset without data in problems and on its plots", async () => {
    const { plots, problems } = await preparePlots(config, { memory, files });
    assert.deepEqual(problems,
      [{ name: "missing", message: `no rows were passed in 'memory' under "nowhere"` }]);
    assert.match(plots[4].error, /^dataset "missing": no rows were passed/);
    assert.equal(plots[4].svg, null);
  });

  it("turns a render failure into the plot's error, keeping the other plots", async () => {
    const { plots } = await preparePlots({
      datasets: { values: { inline: people } },
      plotList: [
        { dataset: { name: "inline" }, customSpec: { mark: "no-such-mark" } },
        { dataset: { name: "inline" }, ...bar("language") },
      ],
    });
    assert.equal(typeof plots[0].error, "string");
    assert.equal(plots[0].svg, null);
    assert.equal(plots[1].error, null);
    assert.match(plots[1].svg, /^<svg/);
  });

  it("takes the result of readDatasetFiles, keeping its reasons", async () => {
    const fileConfig = {
      datasets: { files: { people: "people.csv" } },
      plotList: [{ dataset: { name: "people" }, ...bar("language") }],
    };
    const read = await readDatasetFiles(fileConfig, "/no/such/directory");
    const { plots, problems } = await preparePlots(fileConfig, read);
    assert.deepEqual(problems,
      [{ name: "people", message: 'file "people.csv" was not found' }]);
    assert.equal(plots[0].error, 'dataset "people": file "people.csv" was not found');
  });

  it("draws each SVG as wide as its card's columns, less the menu's strip", async () => {
    const { plots } = await preparePlots({
      datasets: { values: { inline: people } },
      plotList: [
        { dataset: { name: "inline" }, ...bar("language") },
        { dataset: { name: "inline" }, ...bar("language"), plotCardSpan: 3 },
        { dataset: { name: "inline" }, ...bar("language"), config: { actions: false } },
      ],
    });
    assert.match(plots[0].svg, /^<svg[^>]* width="362"/);
    assert.match(plots[1].svg, /^<svg[^>]* width="1162"/);
    assert.match(plots[2].svg, /^<svg[^>]* width="400"/);
  });

  it("draws each SVG as wide as the column width the caller gives", async () => {
    const { plots } = await preparePlots({
      datasets: { values: { inline: people } },
      plotList: [
        { dataset: { name: "inline" }, ...bar("language"), config: { actions: false } },
        { dataset: { name: "inline" }, ...bar("language"), plotCardSpan: 2 },
      ],
    }, { columnWidth: 360 });
    assert.match(plots[0].svg, /^<svg[^>]* width="360"/);
    assert.match(plots[1].svg, /^<svg[^>]* width="682"/);
  });

  it("throws unless the column width is a positive number", async () => {
    const config = { datasets: { values: { inline: people } },
                     plotList: [{ dataset: { name: "inline" }, ...bar("language") }] };
    for (const columnWidth of ["360", 0, -1, NaN]) {
      await assert.rejects(preparePlots(config, { columnWidth }), /'columnWidth' must be a positive number/);
    }
  });

  it("throws on an invalid config", async () => {
    await assert.rejects(preparePlots({ datasets: {} }), /Invalid plots config/);
  });

  it("changes neither the config nor the data", async () => {
    const configBefore = structuredClone(config);
    const filesBefore = structuredClone(files);
    const memoryBefore = structuredClone(memory);
    await preparePlots(config, { memory, files });
    assert.deepEqual(config, configBefore);
    assert.deepEqual(files, filesBefore);
    assert.deepEqual(memory, memoryBefore);
  });
});
