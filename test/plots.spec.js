import { strict as assert } from "assert";
import * as vegaLite from "vega-lite";
import { barPlotCount } from "../lib/plots.js";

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
});
