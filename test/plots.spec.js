import { strict as assert } from "assert";
import * as vegaLite from "vega-lite";
import { barPlotCount, makeColorSpec } from "../lib/plots.js";

const rows = [
  { dataset: "A", gender: "female" },
  { dataset: "A", gender: "male" },
  { dataset: "B", gender: "female" },
];

describe("barPlotCount", () => {
  it("builds a Vega-Lite spec that compiles", () => {
    const spec = barPlotCount({ data: rows, xVar: "dataset", title: "Counts" });

    assert.equal(typeof spec, "object");
    assert.match(spec.$schema, /vega-lite/);

    const dataLayer = spec.layer.find((layer) => layer.description === "_data_layer");
    assert.ok(dataLayer, "spec has a _data_layer layer");
    assert.equal(dataLayer.encoding.x.field, "dataset");

    // Throws if the spec is not valid Vega-Lite.
    assert.doesNotThrow(() => vegaLite.compile(spec));
  });

  it("applies an object palette to the color scale of the data layer", () => {
    const palette = { female: "#ff69b4", male: "steelblue" };
    const spec = barPlotCount({ data: rows, xVar: "dataset", colorVar: "gender", palette });

    const dataLayer = spec.layer.find((layer) => layer.description === "_data_layer");
    assert.deepEqual(dataLayer.encoding.color.scale, {
      domain: ["female", "male"],
      range: ["#ff69b4", "steelblue"],
    });
    assert.doesNotThrow(() => vegaLite.compile(spec));
  });
});

describe("makeColorSpec", () => {
  it("turns a palette name into a scheme", () => {
    assert.deepEqual(makeColorSpec("tableau10"), { scheme: "tableau10" });
  });

  it("turns a list of colors into a range", () => {
    assert.deepEqual(makeColorSpec(["red", "blue"]), { range: ["red", "blue"] });
  });

  it("turns a value-to-color object into a matching domain and range", () => {
    assert.deepEqual(
      makeColorSpec({ female: "#ff69b4", male: "steelblue" }),
      { domain: ["female", "male"], range: ["#ff69b4", "steelblue"] },
    );
  });
});
