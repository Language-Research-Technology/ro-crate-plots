import { strict as assert } from "assert";
import { collectDatasets, renderSvg, preparePlots } from "../lib/prepareplots.js";
import { readDatasetFiles } from "../lib/readfiles.js";
import {
  barPlotCount, barPlotPercent, boxPlot, histogramPlot, scatterPlot,
} from "../lib/plots.js";

// A config with one plot per dataset, so every dataset is referenced.
function configWith(datasets) {
  return {
    datasets,
    plotList: Object.keys(datasets).map((name) => ({
      dataset: { name },
      specRecipe: { plotFunction: "barPlotCount", args: {} },
    })),
  };
}

// Collects a single dataset named "d" and returns { data, problem }.
function collectOne(dataset, data) {
  const { datasets, problems } = collectDatasets(configWith({ d: dataset }), data);
  return { data: datasets.d, problem: problems[0]?.message };
}

describe("collectDatasets", () => {
  describe("values datasets", () => {
    it("returns the values from the config", () => {
      const values = [{ group: "A", n: 3 }];
      const { data, problem } = collectOne({ values });
      assert.equal(problem, undefined);
      assert.equal(data, values);
    });

    it("reports rows that are not objects", () => {
      const { problem } = collectOne({ values: [{ a: 1 }, "b"] });
      assert.match(problem, /'values' row 2 is not an object/);
    });

    it("ignores supplied data for a values dataset", () => {
      const values = [{ a: 1 }];
      const { data } = collectOne({ values }, { d: [{ a: 2 }] });
      assert.equal(data, values);
    });
  });

  describe("table and path datasets", () => {
    it("returns the data supplied for the dataset name", () => {
      const supplied = [{ a: 1 }, { a: 2 }];
      for (const dataset of [{ table: "T" }, { path: "d.csv" }]) {
        const { data, problem } = collectOne(dataset, { d: supplied });
        assert.equal(problem, undefined);
        assert.equal(data, supplied);
      }
    });

    it("reports missing data, naming where it should come from", () => {
      assert.match(collectOne({ table: "T" }, {}).problem,
                   /no data was supplied \(table "T"\)/);
      assert.match(collectOne({ path: "d.csv" }).problem,
                   /no data was supplied \(file "d\.csv"\)/);
    });

    it("reports the caller's own problem for a dataset without data", () => {
      const config = configWith({ d: { path: "d.csv" } });
      const supplied = [
        { name: "d", message: 'file "d.csv" was not found' },
        { name: "unused", message: "ignored" },
      ];
      const { problems } = collectDatasets(config, {}, supplied);
      assert.deepEqual(problems, [{ name: "d", message: 'file "d.csv" was not found' }]);
    });

    it("reports supplied data that is not an array of row objects", () => {
      assert.match(collectOne({ table: "T" }, { d: { a: [1] } }).problem,
                   /the data supplied \(table "T"\) must be an array of rows/);
      assert.match(collectOne({ path: "d.csv" }, { d: [1] }).problem,
                   /the data supplied \(file "d\.csv"\) row 1 is not an object/);
    });
  });

  describe("which datasets are collected", () => {
    it("collects only datasets referenced by some plot, each once", () => {
      const config = configWith({ used: { values: [{ a: 1 }] } });
      config.datasets.unused = { table: "T" };
      config.plotList.push({ dataset: { name: "used" }, customSpec: { mark: "bar" } });

      const { datasets, problems } = collectDatasets(config);
      assert.deepEqual(Object.keys(datasets), ["used"]);
      assert.deepEqual(problems, []);
    });

    it("collects the good datasets when others fail", () => {
      const config = configWith({
        good: { values: [{ a: 1 }] },
        missing: { table: "T" },
        alsoGood: { path: "ok.csv" },
      });
      const { datasets, problems } = collectDatasets(config, { alsoGood: [{ a: 1 }] });

      assert.deepEqual(Object.keys(datasets).sort(), ["alsoGood", "good"]);
      assert.deepEqual(problems.map((p) => p.name), ["missing"]);
    });

    it("returns nothing for a config with no plots", () => {
      const result = collectDatasets({ datasets: { d: { values: [] } }, plotList: [] });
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
      fromFile: { path: "people.csv" },
      fromTable: { table: "people" },
      inline: { values: people },
      missing: { table: "nowhere" },
    },
    plotList: [
      { id: "by-language", dataset: { name: "fromFile" }, ...bar("language") },
      { id: "by-name", dataset: { name: "fromFile" }, ...bar("name") },
      { dataset: { name: "fromTable" }, ...bar("year") },
      { dataset: { name: "inline" }, ...bar("language") },
      { dataset: { name: "missing" }, ...bar("language") },
    ],
  };
  const data = { fromFile: people, fromTable: people };

  it("prepares a spec and an SVG for each plot, in plotList order", async () => {
    const { plots } = await preparePlots(config, { data });
    assert.deepEqual(plots.map((plot) => plot.label), [
      'Plot 1 ("by-language")', 'Plot 2 ("by-name")', "Plot 3", "Plot 4", "Plot 5",
    ]);
    for (const plot of plots.slice(0, 4)) {
      assert.equal(plot.error, null, plot.label);
      assert.match(plot.svg, /^<svg/, plot.label);
    }
  });

  it("embeds in each spec only the columns its plot uses", async () => {
    const { plots } = await preparePlots(config, { data });
    assert.deepEqual(Object.keys(plots[0].spec.data.values[0]), ["language"]);
    assert.deepEqual(Object.keys(plots[1].spec.data.values[0]), ["name"]);
  });

  it("reports a dataset without data in problems and on its plots", async () => {
    const { plots, problems } = await preparePlots(config, { data });
    assert.deepEqual(problems,
      [{ name: "missing", message: 'no data was supplied (table "nowhere")' }]);
    assert.match(plots[4].error, /^dataset "missing": no data was supplied/);
    assert.equal(plots[4].svg, null);
  });

  it("turns a render failure into the plot's error, keeping the other plots", async () => {
    const { plots } = await preparePlots({
      datasets: { inline: { values: people } },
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
      datasets: { people: { path: "people.csv" } },
      plotList: [{ dataset: { name: "people" }, ...bar("language") }],
    };
    const files = await readDatasetFiles(fileConfig, "/no/such/directory");
    const { plots, problems } = await preparePlots(fileConfig, files);
    assert.deepEqual(problems,
      [{ name: "people", message: 'file "people.csv" was not found' }]);
    assert.equal(plots[0].error, 'dataset "people": file "people.csv" was not found');
  });

  it("draws each SVG as wide as its card's columns, less the menu's strip", async () => {
    const { plots } = await preparePlots({
      datasets: { inline: { values: people } },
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
      datasets: { inline: { values: people } },
      plotList: [
        { dataset: { name: "inline" }, ...bar("language"), config: { actions: false } },
        { dataset: { name: "inline" }, ...bar("language"), plotCardSpan: 2 },
      ],
    }, { columnWidth: 360 });
    assert.match(plots[0].svg, /^<svg[^>]* width="360"/);
    assert.match(plots[1].svg, /^<svg[^>]* width="682"/);
  });

  it("throws unless the column width is a positive number", async () => {
    const config = { datasets: { inline: { values: people } },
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
    const dataBefore = structuredClone(data);
    await preparePlots(config, { data });
    assert.deepEqual(config, configBefore);
    assert.deepEqual(data, dataBefore);
  });
});
