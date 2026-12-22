import { strict as assert } from "assert";
import { buildSpecs, specFileList } from "../lib/buildspecs.js";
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

function specRecipe(plotFunction, args) {
  return { specRecipe: { plotFunction, args } };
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
            ...specRecipe("barPlotCount", { xVar: "language" }) },
          { dataset: { name: "people" }, ...specRecipe("barPlotCount", { xVar: "born" }) },
        ],
      });

      assert.equal(results.length, 2);
      assert.equal(results[0].label, 'Plot 1 ("langs")');
      assert.equal(results[0].id, "langs");
      assert.equal(results[0].title, "Languages");
      assert.equal(results[0].span, 2);
      assert.equal(results[0].datasetName, "people");
      assert.equal(results[0].specWithoutData.data.name, "people");
      assert.equal(results[0].specWithoutData.data.values, undefined);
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
        { ...specRecipe("barPlotCount", { xVar: "language" }), config: { renderer: "svg" } },
        { actions: false, renderer: "canvas" }));
      assert.deepEqual(result.embedOptions, { actions: false, renderer: "svg" });
    });

    it("gives a plot whose dataset failed that dataset's problem as its error", () => {
      const config = validatePlotsConfig({
        datasets: { good: { values: people }, bad: { table: "T" } },
        plotList: [
          { dataset: { name: "bad" }, ...specRecipe("barPlotCount", { xVar: "language" }) },
          { dataset: { name: "good" }, ...specRecipe("barPlotCount", { xVar: "language" }) },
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
          { dataset: { name: "people" }, ...specRecipe("noSuchPlot", {}) },
          { dataset: { name: "people" }, ...specRecipe("barPlotCount", { xVar: "language" }) },
        ],
      });
      assert.match(results[0].error, /unknown plot function "noSuchPlot"/);
      assert.equal(results[1].error, null);
    });

    it("changes neither the config nor the data", () => {
      const config = validatePlotsConfig(onePlot(specRecipe("barPlotCount", { xVar: "language" })));
      const before = structuredClone(config);
      const data = structuredClone(people);

      const [result] = buildSpecs(config, { datasets: { people: data }, problems: [] });
      result.spec.data.values[0].language = "changed";

      assert.deepEqual(config, before);
      assert.deepEqual(data, people);
    });
  });

  describe("specRecipe plots", () => {
    it("embeds only the columns named by the field arguments", () => {
      const [result] = build(onePlot(
        specRecipe("barPlotCount", { xVar: "language", colorVar: "born" })));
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
        const [result] = build(onePlot(specRecipe(plotFunction, args)));
        assert.equal(result.error, null, plotFunction);
        assert.match(result.spec.$schema, /vega-lite/, plotFunction);
        assert.ok(!embeddedColumns(result.spec).includes("name"), plotFunction);
      }
    });

    it("warns about a field argument that isn't a column", () => {
      const [result] = build(onePlot(specRecipe("barPlotCount", { xVar: "langauge" })));
      assert.deepEqual(result.warnings, ['field "langauge" is not in dataset "people"']);
    });

    it("reports a map plot as not supported yet", () => {
      const [result] = build(onePlot(specRecipe("plotMapHeatmap", {})));
      assert.equal(result.error, "map plots are not supported yet");
    });

    it("turns an error thrown by a plot function into the plot's error", () => {
      const [result] = build(onePlot(specRecipe("histogramPlot", { xVar: "year" })));
      assert.equal(result.spec, null);
      assert.match(result.error, /histogramPlot needs 'xType'/);
    });

    it("reports an unknown plot function, listing the available ones", () => {
      const [result] = build(onePlot(specRecipe("pieChart", {})));
      assert.match(result.error, /unknown plot function "pieChart" \(available: .*barPlotCount/);
    });

    it("uses specRecipe when customSpec is empty", () => {
      const [result] = build(onePlot(
        { ...specRecipe("barPlotCount", { xVar: "language" }), customSpec: {} }));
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

    it("embeds the values keeping the data's name and format", () => {
      const [result] = build(onePlot(vegaLite({
        data: { name: "people", format: { type: "json" } },
        mark: "bar",
        encoding: { x: { field: "language" } },
      })));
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

    it("warns when a Vega spec has no data entry for the dataset", () => {
      const [result] = build(onePlot({
        customSpec: { $schema: VEGA_SCHEMA, data: [{ name: "elsewhere" }], marks: [] },
      }));
      assert.match(result.warnings[0], /no data entry named "people", so no data was embedded/);
    });

    it("skips data entries that aren't objects when looking for the dataset's", () => {
      const [result] = build(onePlot({
        customSpec: { $schema: VEGA_SCHEMA, data: [null, { name: "people" }], marks: [] },
      }));
      assert.equal(result.error, null);
      assert.deepEqual(result.warnings, []);
      assert.ok(result.spec.data[1].values, "the dataset's entry gets the data");
    });

    it("warns when a Vega spec has no data list at all", () => {
      const [result] = build(onePlot({ customSpec: { $schema: VEGA_SCHEMA, marks: [] } }));
      assert.equal(result.error, null);
      assert.match(result.warnings[0], /no data entry named "people", so no data was embedded/);
    });
  });
});

describe("specFileList", () => {
  const bar = (xVar) => specRecipe("barPlotCount", { xVar });

  it("names each file by the plot's id, or its position", () => {
    const plots = build({
      datasets: { people: { values: people } },
      plotList: [
        { dataset: { name: "people" }, ...bar("language") },
        { dataset: { name: "people" }, ...specRecipe("noSuchPlot", {}) },
        { id: "births", dataset: { name: "people" }, ...bar("born") },
        { dataset: { name: "people" }, ...bar("year") },
      ],
    });
    // The plot that failed has no spec, so no file; positions still count it
    assert.deepEqual(specFileList(plots).map((file) => file.name),
                     ["plot-1.json", "births.json", "plot-4.json"]);
  });

  it("leaves the data out, naming the dataset instead", () => {
    const plots = build(onePlot(bar("language")));
    const [file] = specFileList(plots);
    assert.equal(file.spec.data.values, undefined);
    assert.equal(file.spec.data.name, "people");
    assert.ok(file.spec.data.format, "the data's format is kept");
    assert.equal(plots[0].spec.data.values.length, 2, "the plot's own spec keeps its data");
  });

  it("gives specs that build the same plot when used as a customSpec", () => {
    const [original] = build(onePlot(bar("language")));
    const [file] = specFileList([original]);
    const [rebuilt] = build(onePlot({ customSpec: file.spec }));

    assert.equal(rebuilt.error, null);
    assert.deepEqual(rebuilt.warnings, []);
    assert.deepEqual(rebuilt.spec, original.spec);
  });

  it("keeps a Vega customSpec's other data entries", () => {
    const customSpec = {
      $schema: VEGA_SCHEMA,
      data: [{ name: "people" }, { name: "lookup", values: [{ a: 1 }] }],
      marks: [{ type: "text", from: { data: "people" }, encode: { enter: { text: { field: "name" } } } }],
    };
    const plots = build(onePlot({ customSpec }));
    assert.ok(plots[0].spec.data[0].values, "the built spec has the data");

    const [file] = specFileList(plots);
    assert.deepEqual(file.spec.data, [{ name: "people" }, { name: "lookup", values: [{ a: 1 }] }]);
  });

  it("has a file for a plot whose dataset is missing: its spec needs only the config", () => {
    const config = validatePlotsConfig({
      datasets: { gone: { table: "T" } },
      plotList: [{ dataset: { name: "gone" }, ...bar("language") }],
    });
    const plots = buildSpecs(config, { datasets: {}, problems: [] });
    assert.equal(plots[0].spec, null);
    assert.match(plots[0].error, /dataset "gone"/);

    const [file] = specFileList(plots);
    assert.equal(file.name, "plot-1.json");
    assert.equal(file.spec.data.name, "gone");
  });

  it("writes a customSpec as it is in the config", () => {
    const customSpec = { mark: "bar", encoding: { x: { field: "language" } } };
    const plots = build(onePlot({ customSpec }));
    assert.ok(plots[0].spec.data.values, "the plot's spec has the data");
    assert.deepEqual(specFileList(plots)[0].spec, customSpec);
  });

  it("throws if two plots would get the same file name", () => {
    const plots = build({
      datasets: { people: { values: people } },
      plotList: [
        { id: "plot-2", dataset: { name: "people" }, ...bar("language") },
        { dataset: { name: "people" }, ...bar("born") },
      ],
    });
    assert.throws(() => specFileList(plots), /same file, "plot-2.json"/);
  });
});
