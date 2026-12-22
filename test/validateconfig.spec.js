import { strict as assert } from "assert";
import { hasCustomSpec, plotLabel, validatePlotsConfig } from "../lib/validateconfig.js";

// A fresh valid config for each test, so tests can modify it freely.
function validConfig() {
  return {
    datasets: {
      speakers: { table: "RepositoryObject" },
      cleaned: { path: "data/speakers-cleaned.csv" },
      manual: { values: [{ group: "A", n: 3 }] },
    },
    globalConfig: { actions: false },
    plotList: [
      {
        id: "speakers-by-dataset",
        title: "Counts of speakers",
        dataset: { name: "speakers" },
        specRecipe: { plotFunction: "barPlotCount", args: { xVar: "dataset_name" } },
        plotCardSpan: 2,
      },
      {
        id: "custom",
        dataset: { name: "manual" },
        customSpec: { $schema: "https://vega.github.io/schema/vega-lite/v6.json", mark: "bar" },
      },
    ],
  };
}

// The problems reported for a config, or [] if it is valid.
function problemsFor(config) {
  try {
    validatePlotsConfig(config);
    return [];
  } catch (error) {
    assert.ok(Array.isArray(error.problems), "error has a problems list");
    return error.problems;
  }
}

// Asserts that exactly one problem is reported, and that it matches `pattern`.
function assertOneProblem(config, pattern) {
  const problems = problemsFor(config);
  assert.equal(problems.length, 1, `expected one problem, got: ${problems.join("; ")}`);
  assert.match(problems[0], pattern);
}

describe("validatePlotsConfig", () => {
  describe("valid configs", () => {
    it("accepts a config using all three types of dataset", () => {
      assert.deepEqual(problemsFor(validConfig()), []);
    });

    it("accepts a config with no plots", () => {
      assert.deepEqual(problemsFor({ datasets: {}, plotList: [] }), []);
    });

    it("accepts an unknown plotFunction (checked when plots are built)", () => {
      const config = validConfig();
      config.plotList[0].specRecipe.plotFunction = "futurePlot";
      assert.deepEqual(problemsFor(config), []);
    });
  });

  describe("normalisation", () => {
    it("defaults plotCardSpan to 1 and keeps given values", () => {
      const result = validatePlotsConfig(validConfig());
      assert.equal(result.plotList[0].plotCardSpan, 2);
      assert.equal(result.plotList[1].plotCardSpan, 1);
    });

    it("does not generate ids for plots without one", () => {
      const config = validConfig();
      delete config.plotList[1].id;
      const result = validatePlotsConfig(config);
      assert.equal(result.plotList[0].id, "speakers-by-dataset");
      assert.equal(Object.hasOwn(result.plotList[1], "id"), false);
    });

    it("defaults globalConfig to an empty object", () => {
      const config = validConfig();
      delete config.globalConfig;
      assert.deepEqual(validatePlotsConfig(config).globalConfig, {});
    });

    it("keeps unknown fields at every level", () => {
      const config = validConfig();
      config.futureOption = { preserved: true };
      config.datasets.speakers.futureDatasetOption = 1;
      config.plotList[0].futurePlotOption = "x";

      const result = validatePlotsConfig(config);
      assert.deepEqual(result.futureOption, { preserved: true });
      assert.equal(result.datasets.speakers.futureDatasetOption, 1);
      assert.equal(result.plotList[0].futurePlotOption, "x");
    });

    it("does not modify the input", () => {
      const config = validConfig();
      const before = structuredClone(config);
      const result = validatePlotsConfig(config);

      assert.deepEqual(config, before);
      assert.notEqual(result, config);
      assert.notEqual(result.plotList[1], config.plotList[1]);
    });
  });

  describe("top level", () => {
    it("rejects a non-object config", () => {
      assertOneProblem(null, /the config must be an object with 'datasets' and 'plotList'/);
      assertOneProblem([], /the config must be an object with 'datasets' and 'plotList'/);
    });

    it("rejects the old { plots: ... } wrapper with a hint", () => {
      const problems = problemsFor({ plots: validConfig() });
      assert.ok(problems.some((p) => /remove the \{ "plots": \.\.\. \} wrapper/.test(p)));
    });

    it("requires datasets to be an object", () => {
      const config = validConfig();
      config.datasets = [];
      // The plots' dataset names can't be checked either, so expect those too.
      assert.match(problemsFor(config)[0], /'datasets' must be an object of named datasets/);
    });

    it("requires plotList to be an array", () => {
      const config = validConfig();
      config.plotList = {};
      assertOneProblem(config, /'plotList' must be an array of plots/);
    });

    it("requires globalConfig, if given, to be an object", () => {
      const config = validConfig();
      config.globalConfig = "actions";
      assertOneProblem(config, /'globalConfig' must be an object of Vega Embed options/);
    });
  });

  describe("datasets", () => {
    it("requires each dataset to be an object", () => {
      const config = validConfig();
      config.datasets.speakers = "speakers.csv";
      assertOneProblem(config, /datasets\["speakers"\] must be an object saying where the data comes from/);
    });

    it("requires exactly one of table, path or values", () => {
      const config = validConfig();
      config.datasets.speakers = { table: "RepositoryObject", path: "x.csv" };
      assertOneProblem(config, /datasets\["speakers"\] must have exactly one.*found table, path/);

      config.datasets.speakers = {};
      assertOneProblem(config, /found none/);
    });

    it("requires table to be a non-empty string", () => {
      const config = validConfig();
      config.datasets.speakers = { table: " " };
      assertOneProblem(config, /\.table must be the name of a table/);
    });

    it("requires path to name a .csv or .json file", () => {
      const config = validConfig();
      config.datasets.cleaned = { path: "data/speakers.xlsx" };
      assertOneProblem(config, /\.path must be a path to a \.csv or \.json file/);
    });

    it("accepts .CSV and .JSON in any case", () => {
      const config = validConfig();
      config.datasets.cleaned = { path: "data/SPEAKERS.CSV" };
      config.datasets.extra = { path: "extra.Json" };
      assert.deepEqual(problemsFor(config), []);
    });

    it("requires values to be an array", () => {
      const config = validConfig();
      config.datasets.manual = { values: { group: "A" } };
      assertOneProblem(config, /\.values must be an array of rows/);
    });
  });

  describe("plots", () => {
    it("accepts a plot without an id", () => {
      const config = validConfig();
      delete config.plotList[0].id;
      assert.deepEqual(problemsFor(config), []);
    });

    it("requires an id, if given, to be letters, digits, '-' or '_' only", () => {
      const config = validConfig();
      for (const id of ["", 7, "two words", "a/b", "é", "plot.json"]) {
        config.plotList[0].id = id;
        assertOneProblem(config, /Plot 1.*: 'id', if given, must be letters, digits, '-' or '_' only/);
      }
      config.plotList[0].id = "Plot_2-b";
      assert.deepEqual(problemsFor(config), []);
    });

    it("rejects duplicate ids", () => {
      const config = validConfig();
      config.plotList[1].id = "speakers-by-dataset";
      assertOneProblem(config, /Plot 2 \("speakers-by-dataset"\): duplicate id/);
    });

    it("requires dataset.name", () => {
      const config = validConfig();
      config.plotList[0].dataset = {};
      assertOneProblem(config, /'dataset' must name one of the config's datasets/);
    });

    it("requires dataset.name to be defined in datasets", () => {
      const config = validConfig();
      config.plotList[0].dataset.name = "missing";
      assertOneProblem(config, /dataset "missing" is not defined/);
    });

    it("rejects a customSpec with data of its own where the dataset's goes", () => {
      const VEGA = "https://vega.github.io/schema/vega/v6.json";
      const cases = [
        [{ mark: "bar", data: { values: [{ a: 1 }] } }, /\(data\.values\)/],
        [{ mark: "bar", data: { url: "people.csv" } }, /\(data\.url\)/],
        [{ $schema: VEGA, data: [{ name: "manual", values: [] }] }, /\('values' in data entry "manual"\)/],
        [{ $schema: VEGA, data: [{ name: "manual", url: "x.json" }] }, /\('url' in data entry "manual"\)/],
      ];
      for (const [customSpec, where] of cases) {
        const config = validConfig();
        config.plotList[1].customSpec = customSpec;
        assertOneProblem(config, /'customSpec' must not contain its own data/);
        assertOneProblem(config, where);
      }
    });

    it("accepts a customSpec naming its dataset, and other Vega data entries", () => {
      const config = validConfig();
      config.plotList[1].customSpec = { mark: "bar", data: { name: "manual", format: { type: "json" } } };
      assert.deepEqual(problemsFor(config), []);

      config.plotList[1].customSpec = {
        $schema: "https://vega.github.io/schema/vega/v6.json",
        data: [{ name: "manual" }, { name: "lookup", values: [{ a: 1 }] }],
      };
      assert.deepEqual(problemsFor(config), []);
    });

    it("requires specRecipe or a non-empty customSpec", () => {
      const config = validConfig();
      config.plotList[1].customSpec = {};
      assertOneProblem(config, /needs either 'specRecipe' or a non-empty 'customSpec'/);
    });

    it("requires each plot to be an object", () => {
      const config = validConfig();
      config.plotList[1] = "scatter";
      assertOneProblem(config, /Plot 2 must be an object with the plot's settings/);
    });

    it("requires specRecipe to be an object", () => {
      const config = validConfig();
      config.plotList[0].specRecipe = "barPlotCount";
      assertOneProblem(config, /'specRecipe' must be an object of the form \{ "plotFunction"/);
    });

    it("requires specRecipe to have a plotFunction and args", () => {
      const config = validConfig();
      config.plotList[0].specRecipe = { plotFunction: "", args: [] };
      const problems = problemsFor(config);
      assert.equal(problems.length, 2);
      assert.match(problems[0], /'specRecipe\.plotFunction' must be the name of a plot function/);
      assert.match(problems[1], /'specRecipe\.args' must be an object of the plot function's arguments/);
    });

    it("rejects makeSpec, naming its new name", () => {
      const config = validConfig();
      config.plotList[0].makeSpec = config.plotList[0].specRecipe;
      delete config.plotList[0].specRecipe;
      assertOneProblem(config, /Plot 1.*: 'makeSpec' is now called 'specRecipe'; rename it/);
    });

    it("rejects generatedSpec", () => {
      const config = validConfig();
      config.plotList[0].generatedSpec = {};
      assertOneProblem(config, /'generatedSpec' is no longer a config field/);
    });

    it("checks the optional fields' types", () => {
      for (const [field, value, pattern] of [
        ["config", "svg", /'config' must be an object of Vega Embed options/],
        ["customSpec", "spec", /'customSpec' must be a Vega or Vega-Lite spec/],
        ["plotCardSpan", 4, /'plotCardSpan' must be 1, 2 or 3/],
        ["plotCardSpan", "2", /'plotCardSpan' must be 1, 2 or 3/],
        ["title", ["a", "b"], /'title' must be a string \(the heading/],
      ]) {
        const config = validConfig();
        config.plotList[0][field] = value;
        assertOneProblem(config, pattern);
      }
    });
  });

  it("reports every problem at once, in the error message too", () => {
    const config = validConfig();
    config.plotList[0].id = "";
    config.plotList[1].dataset.name = "missing";
    config.datasets.cleaned = { path: "x.txt" };

    assert.throws(() => validatePlotsConfig(config), (error) => {
      assert.equal(error.problems.length, 3);
      for (const problem of error.problems) {
        assert.ok(error.message.includes(problem));
      }
      return true;
    });
  });
});

describe("plotLabel", () => {
  it("numbers plots from 1 by position", () => {
    assert.equal(plotLabel({}, 0), "Plot 1");
  });

  it("adds the id when the plot has one", () => {
    assert.equal(plotLabel({ id: "speakers" }, 2), 'Plot 3 ("speakers")');
  });

  it("copes with entries that are not valid plots", () => {
    assert.equal(plotLabel(null, 1), "Plot 2");
    assert.equal(plotLabel({ id: "" }, 1), "Plot 2");
  });
});

describe("hasCustomSpec", () => {
  it("is true for a non-empty customSpec", () => {
    assert.equal(hasCustomSpec({ customSpec: { mark: "bar" } }), true);
  });

  it("is false for an empty or missing customSpec", () => {
    assert.equal(hasCustomSpec({ customSpec: {} }), false);
    assert.equal(hasCustomSpec({ specRecipe: { plotFunction: "barPlotCount", args: {} } }), false);
  });
});
