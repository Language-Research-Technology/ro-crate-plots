import { strict as assert } from "assert";
import { isObject, isVegaSpec } from "../lib/utils.js";

describe("isObject", () => {
  it("is true only for plain objects", () => {
    assert.equal(isObject({}), true);
    assert.equal(isObject([]), false);
    assert.equal(isObject(null), false);
    assert.equal(isObject("a"), false);
  });
});

describe("isVegaSpec", () => {
  it("tells Vega from Vega-Lite by $schema, taking no $schema as Vega-Lite", () => {
    assert.equal(isVegaSpec({ $schema: "https://vega.github.io/schema/vega/v6.json" }), true);
    assert.equal(isVegaSpec({ $schema: "https://vega.github.io/schema/vega-lite/v6.json" }), false);
    assert.equal(isVegaSpec({ data: [] }), false);
  });
});
