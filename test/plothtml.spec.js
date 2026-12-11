import { strict as assert } from "assert";
import * as vega from "vega";
import * as vegaLite from "vega-lite";
import { version as vegaEmbedVersion } from "vega-embed";
import { plotHtml, plotScripts, menuWidth } from "../lib/plothtml.js";
import { VEGA_LICENSES, VEGA_CODE } from "../lib/vegascripts.js";

// A prepared plot, as preparePlots returns it
function preparedPlot(spec) {
  return {
    label: "Plot 1", span: 1, spec,
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400" viewBox="0 0 600 400"></svg>',
    embedOptions: { actions: false }, warnings: [], error: null,
  };
}

// The JSON part of a plot's HTML, parsed
function embeddedJson(html) {
  const start = '<script type="application/json">';
  const json = html.slice(html.indexOf(start) + start.length, html.lastIndexOf("</script>"));
  return JSON.parse(json);
}

describe("plotHtml", () => {
  it("holds the static SVG at its drawn size, shrinking only to fit", () => {
    const html = plotHtml(preparedPlot({ mark: "bar" }));
    assert.match(html, /^<div class="ro-crate-plot"><svg style="max-width: calc\(100% - 0px\); height: auto" xmlns=/);
  });

  it("leaves beside the SVG the strip the interactive view's menu will take", () => {
    const plot = { ...preparedPlot({ mark: "bar" }), embedOptions: {} };
    assert.match(plotHtml(plot), /<svg style="max-width: calc\(100% - 38px\)/);
  });

  it("holds the spec, embed options and menu width as JSON", () => {
    const plot = preparedPlot({ mark: "bar", data: { values: [{ a: "x < y" }] } });
    assert.deepEqual(embeddedJson(plotHtml(plot)),
                     { spec: plot.spec, embedOptions: plot.embedOptions, menuWidth: 0 });
  });

  it("can't be broken out of by a spec containing </script>", () => {
    const plot = preparedPlot({ title: "</script><script>alert(1)</script>" });
    const html = plotHtml(plot);
    assert.equal(html.match(/<\/script/g).length, 1);   // only the closing tag
    assert.equal(embeddedJson(html).spec.title, plot.spec.title);
  });

  it("is empty for a plot with an error", () => {
    const plot = { ...preparedPlot({}), spec: null, svg: null, error: "no data" };
    assert.equal(plotHtml(plot), "");
  });
});

describe("menuWidth", () => {
  it("follows vega-embed: a strip unless actions are off or its style is replaced", () => {
    assert.equal(menuWidth({}), 38);
    assert.equal(menuWidth({ actions: true }), 38);
    assert.equal(menuWidth({ actions: { export: false, source: false } }), 38);
    assert.equal(menuWidth({ actions: false }), 0);
    assert.equal(menuWidth({ defaultStyle: true }), 38);
    assert.equal(menuWidth({ defaultStyle: false }), 0);
    assert.equal(menuWidth({ defaultStyle: ".vega-embed { }" }), 0);
  });

  it("matches the strip in vega-embed's stylesheet", () => {
    // Fails if an upgrade of vega-embed changes the width
    // In the minified build the stylesheet's newlines are written as "\n"
    assert.match(VEGA_CODE, /\.vega-embed\.has-actions \{(\s|\\n)*padding-right: 38px;/);
  });
});

describe("plotScripts", () => {
  it("inlines Vega with its licences by default, then the client", async () => {
    const html = await plotScripts();
    assert.ok(html.startsWith(`<script>\n${VEGA_LICENSES}${VEGA_CODE}\n</script>\n`));
    assert.match(html, /<script>\n\(function plotsClient\(\) \{[\s\S]*\}\)\(\);\n<\/script>\n$/);
    assert.ok(!html.includes("<script src="));
  });

  it("loads Vega from the CDN at the versions that draw the static SVGs", async () => {
    const html = await plotScripts({ vega: "cdn" });
    const sources = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
    assert.deepEqual(sources, [
      `https://cdn.jsdelivr.net/npm/vega@${vega.version}/build/vega.min.js`,
      `https://cdn.jsdelivr.net/npm/vega-lite@${vegaLite.version}/build/vega-lite.min.js`,
      `https://cdn.jsdelivr.net/npm/vega-embed@${vegaEmbedVersion}/build/vega-embed.min.js`,
    ]);
    assert.ok(!html.includes(VEGA_CODE.slice(0, 100)));
    assert.match(html, /function plotsClient/);
  });

  it("rejects an unknown 'vega' option", async () => {
    await assert.rejects(plotScripts({ vega: "local" }), /unknown 'vega' option "local"/);
  });
});
