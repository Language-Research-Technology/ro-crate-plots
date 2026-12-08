import { strict as assert } from "assert";
import { buildSpecs } from "../lib/buildspecs.js";
import { validatePlotsConfig } from "../lib/validateconfig.js";

const people = [
  { name: "Ada", language: "English", year: "1815", born: "London" },
  { name: "Lin", language: "Mandarin", year: "1990", born: "Taipei" },
];

// Builds the specs for a config whose datasets are all `values` datasets.
function build(rawConfig) {
  const config = validatePlotsConfig(rawConfig);
  const datasets = Object.fromEntries(
    Object.entries(config.datasets).map(([name, dataset]) => [name, dataset.values]));
  return buildSpecs(config, { datasets, problems: [] });
}

// A config with one plot on the `people` dataset.
function onePlot(plot, globalConfig) {
  return {
    datasets: { people: { values: people } },
    ...(globalConfig && { globalConfig }),
    plotList: [{ dataset: { name: "people" }, ...plot }],
  };
}

const VEGA_SCHEMA = "https://vega.github.io/schema/vega/v6.json";

function makeSpec(plotFunction, args) {
  return { makeSpec: { plotFunction, args } };
}

// Column names of the data embedded in a Vega-Lite spec.
function embeddedColumns(spec) {
  return Object.keys(spec.data.values[0]).sort();
}

describe("buildSpecs", () => {
  describe("results", () => {
    it("describes each plot, in plotList order", () => {
      const results = build({
        datasets: { people: { values: people } },
        plotList: [
          { id: "langs", title: "Languages", plotCardSpan: 2, dataset: { name: "people" },
            ...makeSpec("barPlotCount", { xVar: "language" }) },
          { dataset: { name: "people" }, ...makeSpec("barPlotCount", { xVar: "born" }) },
        ],
      });

      assert.equal(results.length, 2);
      assert.equal(results[0].label, 'Plot 1 ("langs")');
      assert.equal(results[0].id, "langs");
      assert.equal(results[0].title, "Languages");
      assert.equal(results[0].span, 2);
      assert.equal(results[1].label, "Plot 2");
      assert.equal(results[1].id, undefined);
      assert.equal(results[1].span, 1);
      for (const result of results) {
        assert.equal(result.error, null);
        assert.match(result.spec.$schema, /vega-lite/);
      }
    });

    it("merges embed options, the plot's own taking precedence", () => {
      const [result] = build(onePlot(
        { ...makeSpec("barPlotCount", { xVar: "language" }), config: { renderer: "svg" } },
        { actions: false, renderer: "canvas" }));
      assert.deepEqual(result.embedOptions, { actions: false, renderer: "svg" });
    });

    it("gives a plot whose dataset failed that dataset's problem as its error", () => {
      const config = validatePlotsConfig({
        datasets: { good: { values: people }, bad: { table: "T" } },
        plotList: [
          { dataset: { name: "bad" }, ...makeSpec("barPlotCount", { xVar: "language" }) },
          { dataset: { name: "good" }, ...makeSpec("barPlotCount", { xVar: "language" }) },
        ],
      });
      const [bad, good] = buildSpecs(config, {
        datasets: { good: people },
        problems: [{ name: "bad", message: 'no data was supplied (table "T")' }],
      });

      assert.equal(bad.spec, null);
      assert.equal(bad.error, 'dataset "bad": no data was supplied (table "T")');
      assert.equal(good.error, null);
    });

    it("builds the good plots when one fails", () => {
      const results = build({
        datasets: { people: { values: people } },
        plotList: [
          { dataset: { name: "people" }, ...makeSpec("noSuchPlot", {}) },
          { dataset: { name: "people" }, ...makeSpec("barPlotCount", { xVar: "language" }) },
        ],
      });
      assert.match(results[0].error, /unknown plot function "noSuchPlot"/);
      assert.equal(results[1].error, null);
    });

    it("changes neither the config nor the data", () => {
      const config = validatePlotsConfig(onePlot(makeSpec("barPlotCount", { xVar: "language" })));
      const before = structuredClone(config);
      const data = structuredClone(people);

      const [result] = buildSpecs(config, { datasets: { people: data }, problems: [] });
      result.spec.data.values[0].language = "changed";

      assert.deepEqual(config, before);
      assert.deepEqual(data, people);
    });
  });

  describe("makeSpec plots", () => {
    it("embeds only the columns named by the field arguments", () => {
      const [result] = build(onePlot(
        makeSpec("barPlotCount", { xVar: "language", colorVar: "born" })));
      assert.deepEqual(embeddedColumns(result.spec), ["born", "language"]);
      assert.equal(result.spec.data.values.length, 2);
    });

    it("builds each builder's plot", () => {
      const cases = [
        ["barPlotCount", { xVar: "language" }],
        ["barPlotPercent", { xVar: "language", colorVar: "born" }],
        ["scatterPlot", { xVar: "year", yVar: "year" }],
        ["boxPlot", { xVar: "language", yVar: "year", yType: "quantitative" }],
        ["histogramPlot", { xVar: "year", xType: "quantitative" }],
      ];
      for (const [plotFunction, args] of cases) {
        const [result] = build(onePlot(makeSpec(plotFunction, args)));
        assert.equal(result.error, null, plotFunction);
        assert.match(result.spec.$schema, /vega-lite/, plotFunction);
        assert.ok(!embeddedColumns(result.spec).includes("name"), plotFunction);
      }
    });

    it("warns about a field argument that isn't a column", () => {
      const [result] = build(onePlot(makeSpec("barPlotCount", { xVar: "langauge" })));
      assert.deepEqual(result.warnings, ['field "langauge" is not in dataset "people"']);
    });

    it("reports a map plot as not supported yet", () => {
      const [result] = build(onePlot(makeSpec("plotMapHeatmap", {})));
      assert.equal(result.error, "map plots are not supported yet");
    });

    it("turns an error thrown by a builder into the plot's error", () => {
      const [result] = build(onePlot(makeSpec("histogramPlot", { xVar: "year" })));
      assert.equal(result.spec, null);
      assert.match(result.error, /histogramPlot needs 'xType'/);
    });

    it("reports an unknown builder, listing the available ones", () => {
      const [result] = build(onePlot(makeSpec("pieChart", {})));
      assert.match(result.error, /unknown plot function "pieChart" \(available: .*barPlotCount/);
    });

    it("uses makeSpec when customSpec is empty", () => {
      const [result] = build(onePlot(
        { ...makeSpec("barPlotCount", { xVar: "language" }), customSpec: {} }));
      assert.deepEqual(embeddedColumns(result.spec), ["language"]);
    });
  });

  describe("customSpec plots", () => {
    const vegaLite = (spec) => ({
      customSpec: { $schema: "https://vega.github.io/schema/vega-lite/v6.json", ...spec },
    });

    it("embeds only the columns the spec mentions as fields", () => {
      const [result] = build(onePlot(vegaLite({
        mark: "bar",
        encoding: { x: { field: "language" }, y: { aggregate: "count" } },
      })));
      assert.equal(result.error, null);
      assert.deepEqual(embeddedColumns(result.spec), ["language"]);
      assert.deepEqual(result.warnings, []);
    });

    it("keeps columns named in lists such as fold or repeat", () => {
      const [result] = build(onePlot(vegaLite({
        repeat: ["language", "born"],
        spec: { mark: "bar", encoding: { x: { field: { repeat: "repeat" } } } },
      })));
      assert.deepEqual(embeddedColumns(result.spec), ["born", "language"]);
    });

    it("keeps columns referred to in expressions", () => {
      const [result] = build(onePlot(vegaLite({
        transform: [
          { filter: "datum.year > 1900" },
          { calculate: "datum['born'] + ', ' + datum[\"name\"]", as: "label" },
        ],
        mark: "text",
        encoding: { text: { field: "label" } },
      })));
      assert.deepEqual(embeddedColumns(result.spec), ["born", "name", "year"]);
    });

    it("doesn't count a longer name in an expression as a mention", () => {
      const [result] = build(onePlot(vegaLite({
        transform: [{ filter: "datum.years > 0" }],
        mark: "bar",
        encoding: { x: { field: "language" } },
      })));
      assert.deepEqual(embeddedColumns(result.spec), ["language"]);
    });

    it("warns about a field that is neither a column nor created in the spec", () => {
      const [result] = build(onePlot(vegaLite({
        transform: [{ calculate: "datum.year * 1", as: "yearNumber" }],
        mark: "point",
        encoding: { x: { field: "yearNumber" }, y: { field: "langauge" } },
      })));
      assert.deepEqual(result.warnings, ['field "langauge" is not in dataset "people"']);
    });

    describe("column names with a dot", () => {
      const dotted = [{ "speaker.name": "Ada", other: 1 }];
      const withDotted = (field) => ({
        datasets: { people: { values: dotted } },
        plotList: [{ dataset: { name: "people" }, ...vegaLite({
          mark: "bar",
          encoding: { x: { field } },
        }) }],
      });

      it("keeps the column for an escaped field, without warnings", () => {
        const [result] = build(withDotted("speaker\\.name"));
        assert.deepEqual(embeddedColumns(result.spec), ["speaker.name"]);
        assert.deepEqual(result.warnings, []);
      });

      it("keeps the column for an unescaped field, but warns that it reads as nested", () => {
        const [result] = build(withDotted("speaker.name"));
        assert.deepEqual(embeddedColumns(result.spec), ["speaker.name"]);
        assert.deepEqual(result.warnings, [
          'field "speaker.name" refers to a nested value; to use the column ' +
          '"speaker.name", write it as "speaker\\\\.name"',
        ]);
      });
    });

    it("doesn't warn about the key and value fields created by fold", () => {
      const [result] = build(onePlot(vegaLite({
        transform: [{ fold: ["language", "born"] }],
        mark: "bar",
        encoding: { x: { field: "key" }, y: { field: "value" } },
      })));
      assert.deepEqual(result.warnings, []);
    });

    it("leaves a spec with its own values as it is, warning that the dataset is unused", () => {
      const own = [{ a: 1 }];
      const [result] = build(onePlot(vegaLite({
        data: { values: own },
        mark: "bar",
        encoding: { x: { field: "a" } },
      })));
      assert.deepEqual(result.spec.data.values, own);
      assert.deepEqual(result.warnings,
        ['the spec has its own data, so dataset "people" is not used']);
    });

    it("embeds the values in place of a url, keeping the data's name and format", () => {
      const [result] = build(onePlot(vegaLite({
        data: { name: "people", url: "data/people.json", format: { type: "json" } },
        mark: "bar",
        encoding: { x: { field: "language" } },
      })));
      assert.equal(result.spec.data.url, undefined);
      assert.equal(result.spec.data.name, "people");
      assert.deepEqual(result.spec.data.format, { type: "json" });
      assert.deepEqual(embeddedColumns(result.spec), ["language"]);
    });

    it("embeds data into the matching data entry of a Vega spec", () => {
      const [result] = build(onePlot({
        customSpec: {
          $schema: VEGA_SCHEMA,
          data: [{ name: "people" }, { name: "other", values: [] }],
          marks: [{ type: "text", encode: { enter: { text: { field: "name" } } } }],
        },
      }));
      const entry = result.spec.data.find((d) => d.name === "people");
      assert.deepEqual(Object.keys(entry.values[0]), ["name"]);
      assert.deepEqual(result.spec.data.find((d) => d.name === "other").values, []);
    });

    it("leaves a Vega data entry with its own values as it is, with a warning", () => {
      const [result] = build(onePlot({
        customSpec: { $schema: VEGA_SCHEMA, data: [{ name: "people", values: [{ a: 1 }] }], marks: [] },
      }));
      assert.deepEqual(result.spec.data[0].values, [{ a: 1 }]);
      assert.deepEqual(result.warnings,
        ['the spec has its own data, so dataset "people" is not used']);
    });

    it("warns when a Vega spec has no data entry for the dataset", () => {
      const [result] = build(onePlot({
        customSpec: { $schema: VEGA_SCHEMA, data: [{ name: "elsewhere" }], marks: [] },
      }));
      assert.match(result.warnings[0], /no data entry named "people", so no data was embedded/);
    });

    it("warns when a Vega spec has no data list at all", () => {
      const [result] = build(onePlot({ customSpec: { $schema: VEGA_SCHEMA, marks: [] } }));
      assert.equal(result.error, null);
      assert.match(result.warnings[0], /no data entry named "people", so no data was embedded/);
    });
  });
});
