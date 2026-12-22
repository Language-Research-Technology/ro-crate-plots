import { strict as assert } from "assert";
import * as vega from "vega";
import * as vegaLite from "vega-lite";
import {
  barPlotCount, barPlotPercent, boxPlot, histogramPlot, makeColorSpec, scatterPlot,
} from "../lib/plots.js";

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

// Renders a Vega-Lite spec to SVG headlessly and returns the SVG text.
async function renderSvg(spec) {
  const view = new vega.View(vega.parse(vegaLite.compile(spec).spec), { renderer: "none" });
  const svg = await view.toSVG();
  view.finalize();
  return svg;
}

describe("column names with dots or brackets", () => {
  const dotted = [
    { "speaker.name": "Ada", "lang.x": "en", "born[1]": "1815" },
    { "speaker.name": "Lin", "lang.x": "zh", "born[1]": "1990" },
    { "speaker.name": "Lin", "lang.x": "en", "born[1]": "1991" },
  ];

  it("escapes them in field names but not in titles", () => {
    const spec = barPlotCount({ data: dotted, xVar: "speaker.name" });
    const x = spec.layer.find((layer) => layer.description === "_data_layer").encoding.x;
    assert.equal(x.field, "speaker\\.name");
    assert.equal(x.title, "speaker.name");
  });

  it("plots the columns' values with every builder", async () => {
    const specs = [
      barPlotCount({ data: dotted, xVar: "speaker.name", colorVar: "lang.x" }),
      barPlotPercent({ data: dotted, xVar: "speaker.name", colorVar: "lang.x" }),
      scatterPlot({ data: dotted, xVar: "born[1]", yVar: "born[1]" }),
      boxPlot({ data: dotted, xVar: "lang.x", xType: "nominal", yVar: "born[1]", yType: "quantitative" }),
      histogramPlot({ data: dotted, xVar: "born[1]", xType: "quantitative" }),
    ];
    for (const spec of specs) {
      const svg = await renderSvg(spec);
      // Unescaped, Vega-Lite finds no values and reports every row as invalid.
      assert.doesNotMatch(svg, /invalid values/);
    }
    assert.match(await renderSvg(specs[0]), />Ada<.*>Lin</s);
  });
});

describe("stackBars without colorVar", () => {
  // Runs fn while recording anything printed with console.info or .warn.
  function printed(fn) {
    const { info, warn } = console;
    const messages = [];
    console.info = (message) => messages.push(message);
    console.warn = (message) => messages.push(message);
    try {
      fn();
    } finally {
      console.info = info;
      console.warn = warn;
    }
    return messages;
  }

  it("is ignored without printing anything: the bars are side by side", () => {
    for (const builder of [barPlotCount, barPlotPercent]) {
      let spec;
      const messages = printed(() => {
        spec = builder({ data: rows, xVar: "dataset", stackBars: "stack" });
      });
      assert.deepEqual(messages, []);
      const encoding = spec.layer.find((layer) => layer.description === "_data_layer").encoding;
      assert.equal(encoding.y.stack, builder === barPlotPercent ? false : undefined);
    }
  });

  it("still stacks by default", () => {
    const spec = barPlotCount({ data: rows, xVar: "dataset", colorVar: "gender" });
    const encoding = spec.layer.find((layer) => layer.description === "_data_layer").encoding;
    assert.equal(encoding.xOffset, undefined);
  });
});

describe("histogramPlot", () => {
  const years = [{ year: "1815" }, { year: "1990" }];

  it("throws when xType isn't quantitative or temporal", () => {
    assert.throws(() => histogramPlot({ data: years, xVar: "year" }),
                  /histogramPlot needs 'xType' "quantitative" or "temporal".*\(got undefined\)/);
    assert.throws(() => histogramPlot({ data: years, xVar: "year", xType: "nominal" }),
                  /\(got "nominal"\)/);
  });

  it("throws for dates without xTimeUnit", () => {
    assert.throws(() => histogramPlot({ data: years, xVar: "year", xType: "temporal" }),
                  /histogramPlot needs 'xTimeUnit'/);
  });

  it("builds histograms of numbers and of dates", () => {
    assert.ok(histogramPlot({ data: years, xVar: "year", xType: "quantitative" }));
    assert.ok(histogramPlot({ data: years, xVar: "year", xType: "temporal", xTimeUnit: "year" }));
  });
});

describe("boxPlot", () => {
  const people = [{ lang: "English", year: "1815" }, { lang: "Mandarin", year: "1990" }];

  it("throws when neither xType nor yType is quantitative or temporal", () => {
    assert.throws(() => boxPlot({ data: people, xVar: "lang", yVar: "year" }),
                  /boxPlot needs 'xType' or 'yType' "quantitative" or "temporal".*\(got xType undefined, yType undefined\)/);
    assert.throws(() => boxPlot({ data: people, xVar: "lang", xType: "nominal",
                                  yVar: "year", yType: "nominal" }),
                  /\(got xType "nominal", yType "nominal"\)/);
  });

  it("lets a number axis leave out zero, and leaves a time axis alone", () => {
    // Time scales have no zero: Vega-Lite would drop the setting with a warning
    const encoding = (spec) => spec.layer.find((layer) => layer.encoding).encoding;
    const numbers = boxPlot({ data: people, xVar: "lang", yVar: "year", yType: "quantitative" });
    assert.deepEqual(encoding(numbers).y.scale, { zero: false });
    const dates = boxPlot({ data: people, xVar: "lang", yVar: "year", yType: "temporal" });
    assert.equal(encoding(dates).y.scale, undefined);
    const datesOnX = boxPlot({ data: people, xVar: "year", xType: "temporal", yVar: "lang" });
    assert.equal(encoding(datesOnX).x.scale, undefined);
  });

  it("builds box plots of numbers and of dates, on either axis", () => {
    assert.ok(boxPlot({ data: people, xVar: "lang", yVar: "year", yType: "quantitative" }));
    assert.ok(boxPlot({ data: people, xVar: "year", xType: "temporal", yVar: "lang" }));
  });
});

describe("invalid arguments", () => {
  const people = [{ lang: "English", year: "1815" }];

  it("throws on data that is neither rows nor a dataset name", () => {
    assert.throws(() => barPlotCount({ data: { lang: "English" }, xVar: "dataset" }),
                  /'data' must be the rows \(an array\) or a dataset name \(a string\)/);
  });

  it("throws on an unknown invalidValues, naming the plot function", () => {
    assert.throws(() => barPlotCount({ data: rows, xVar: "dataset", invalidValues: "hid" }),
                  /barPlotCount needs 'invalidValues' "show" or "hide" \(got "hid"\)/);
    assert.throws(() => scatterPlot({ data: people, xVar: "year", yVar: "year", invalidValues: 1 }),
                  /scatterPlot needs 'invalidValues'.*\(got 1\)/);
  });

  it("throws on an unknown stackBars, with or without colorVar", () => {
    for (const colorVar of [undefined, "gender"]) {
      assert.throws(() => barPlotCount({ data: rows, xVar: "dataset", colorVar, stackBars: "stak" }),
                    /barPlotCount needs 'stackBars' "stack" or "side_by_side" \(got "stak"\)/);
      assert.throws(() => barPlotPercent({ data: rows, xVar: "dataset", colorVar, stackBars: "stak" }),
                    /barPlotPercent needs 'stackBars' "stack", "stack_and_normalize" or "side_by_side"/);
    }
  });

  it("throws on a sort that isn't an order or an array", () => {
    for (const builder of [barPlotCount, barPlotPercent]) {
      assert.throws(() => builder({ data: rows, xVar: "dataset", sort: "up" }),
                    /needs 'sort' "ascending", "descending" or an array of values \(got "up"\)/);
    }
    assert.throws(() => boxPlot({ data: people, xVar: "lang", yVar: "year",
                                  yType: "quantitative", sort: "ascending" }),
                  /boxPlot needs 'sort' to be an array of values \(got "ascending"\)/);
  });

  it("accepts the valid sorts", () => {
    for (const sort of ["ascending", "descending", ["B", "A"]]) {
      assert.ok(barPlotCount({ data: rows, xVar: "dataset", sort }));
      assert.ok(barPlotPercent({ data: rows, xVar: "dataset", sort }));
    }
  });
});
