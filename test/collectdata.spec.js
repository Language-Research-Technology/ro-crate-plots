import { strict as assert } from "assert";
import { collectDatasets } from "../lib/collectdata.js";

// A config with one plot per dataset, so every dataset is referenced.
function configWith(datasets) {
  return {
    datasets,
    plotList: Object.keys(datasets).map((name) => ({
      dataset: { name },
      makeSpec: { plotFunction: "barPlotCount", args: {} },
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
