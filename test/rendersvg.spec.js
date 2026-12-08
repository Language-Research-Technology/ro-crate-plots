import { strict as assert } from "assert";
import { renderSvg } from "../lib/rendersvg.js";
import { isVegaSpec } from "../lib/utils.js";
import {
  barPlotCount, barPlotPercent, boxPlot, histogramPlot, scatterPlot,
} from "../lib/plots.js";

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

describe("isVegaSpec", () => {
  it("tells Vega from Vega-Lite by $schema, taking no $schema as Vega-Lite", () => {
    assert.equal(isVegaSpec(vegaSpec), true);
    assert.equal(isVegaSpec({ $schema: "https://vega.github.io/schema/vega-lite/v6.json" }), false);
    assert.equal(isVegaSpec({ data: [] }), false);
  });
});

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
  for (const [name, makeSpec] of Object.entries(specs)) {
    it(`renders a ${name} spec`, async () => {
      const svg = await renderSvg(makeSpec());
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
    assert.match(svgTag(svg), /width="600" height="400" viewBox="0 0 600 400"/);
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
