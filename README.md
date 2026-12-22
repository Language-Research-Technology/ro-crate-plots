# ro-crate-plots

**This code is in active development.**

Plots of tabular data for RO-Crate sites, made with
[Vega](https://vega.github.io/vega/) and
[Vega-Lite](https://vega.github.io/vega-lite/).

The library takes in a JSON config and data, and produces self-contained
plots, which can be embedded into HTML pages. Each plot comes as a static SVG, drawn in advance, plus its Vega spec, so a page shows the plot at once and becomes interactive (tooltips, an actions menu) when its scripts run.

The data usually comes from RO-Crate metadata turned into tables, for example
with [roctable](https://github.com/ptsefton/roctable), but any tabular data
works.

ro-crate-plots is used by
[ro-crate-static-site](https://github.com/Language-Research-Technology/ro-crate-static-site)
and collection2crate. It can also make a standalone dashboard page.

## Contents

- [Installation](#installation)
- [The config](#the-config)
- [Plot functions](#plot-functions)
- [Custom specs](#custom-specs)
- [Making plots](#making-plots)
- [The standalone dashboard](#the-standalone-dashboard)
- [Spec files](#spec-files)
- [Example](#example)
- [Development](#development)

## Installation

```bash
npm install github:Language-Research-Technology/ro-crate-plots
```

The functions are imported from two places, depending on where your code
runs:

```js
// Works in Node and in the browser
import { preparePlots, plotHtml, plotScripts } from "ro-crate-plots";

// Node only: these read and write files
import { readDatasetFiles, renderTemplate } from "ro-crate-plots/node";
```

- `ro-crate-plots` has everything needed to make plots and put them on a
  page: `preparePlots`, `plotHtml`, `plotScripts`, `specFileList`,
  `validatePlotsConfig` and the plot functions. It never touches the file
  system, so it also works in the browser, e.g. in a web app.
- `ro-crate-plots/node` adds what needs the file system:
  `readDatasetFiles` reads the data files a config names, and
  `renderTemplate` writes a standalone dashboard page.

## The config

A config describes the data sources and the plots, not how a page arranges them. It is a JSON object like the one below:

```json
{
  "datasets": {
    "memory": {
      "speakers": "RepositoryObject"
    },
    "values": {
      "manual": [{ "group": "A", "n": 3 }, { "group": "B", "n": 5 }]
    }
  },
  "globalConfig": { "actions": { "editor": false } },
  "plotList": [
    {
      "id": "speakers-by-dataset",
      "title": "Speakers by dataset",
      "dataset": { "name": "speakers" },
      "specRecipe": {
        "plotFunction": "barPlotCount",
        "args": { "xVar": "dataset_name", "xTitle": "Dataset" }
      },
      "plotCardSpan": 2
    },
    {
      "dataset": { "name": "manual" },
      "customSpec": {
        "$schema": "https://vega.github.io/schema/vega-lite/v6.json",
        "mark": "bar",
        "encoding": {
          "x": { "field": "group", "type": "nominal" },
          "y": { "field": "n", "type": "quantitative" }
        }
      },
      "config": { "actions": false }
    }
  ]
}
```

### Datasets

`datasets` groups the datasets by where their data is. In each group, a
dataset's name (its key) maps to what's needed to find its data:

| Group | Form | Where the data is |
|---|---|---|
| `memory` | `"<dataset>": "<name>"` | In your program's memory: rows it has or makes when making the plots (ROCSS makes them from the crate with roctable). You pass them in under this name. |
| `files` | `"<dataset>": "<file>.csv"` or `.json` | In a file, relative to the config file. You pass its rows in under this path; in Node, `readDatasetFiles` reads them for you. A JSON file holds an array of rows. |
| `values` | `"<dataset>": [{...}, ...]` | In the config: the rows themselves. Good for small data. |

Each group is optional, and a dataset name may appear in only one of them.

A dataset can be used by any number of plots. Each plot gets its own copy of
the data, embedded in its spec, so that the spec works on its own (for
example, pasted into the [Vega editor](https://vega.github.io/editor/)). To
keep pages small, each spec holds only the columns the plot uses: for a
[recipe](#plot-functions), the columns its arguments name (`xVar`, `yVar`,
`colorVar`); for a [custom spec](#custom-specs), the columns the spec
mentions. 

### Plots

`plotList` is a list of plots. Each plot has:

| Field | | |
|---|---|---|
| `dataset` | required | `{ "name": "<dataset name>" }`, a key of `datasets`. |
| `specRecipe` | required, unless there is a `customSpec` | The plot described at a higher level than a spec: a [plot function](#plot-functions) and its arguments, `{ "plotFunction": "...", "args": {...} }`. The library makes the spec. |
| `customSpec` | required, unless there is a `specRecipe` | A whole Vega or Vega-Lite spec, written by you (see [Custom specs](#custom-specs)). If a plot has both, the `customSpec` is used. |
| `id` | optional | A name for the plot, unique in the list: letters, digits, `-` and `_`. Pages and other configs use it to refer to the plot, and it names the plot's spec file. Plots without an id can't be referred to. |
| `title` | optional | A heading for the plot's card. (A plot can also have its own title, from its spec.) |
| `config` | optional | [Vega Embed options](https://github.com/vega/vega-embed#options) for this plot, e.g. `{ "actions": false }`. |
| `plotCardSpan` | optional | How many grid columns the plot takes: 1, 2 or 3 (default 1). |

`globalConfig` holds Vega Embed options for all plots; a plot's own `config`
overrides them. The example above switches off the actions menu's "Open in
Vega Editor": that action sends the plot's spec, data included, to
vega.github.io.

Invalid configs are reported with every problem at once, each saying what is
expected, e.g. `Plot 2: 'specRecipe.args' must be an object of the plot
function's arguments, e.g. { "xVar": "language" }`. Plots are named
`Plot <n>` (by position, from 1), plus their id if they have one.

## Plot functions

A `specRecipe` names one of these functions:

| Function | Plot | Needs |
|---|---|---|
| `barPlotCount` | Bars of counts of `xVar`'s values, optionally split by `colorVar`. | `xVar` |
| `barPlotPercent` | Like `barPlotCount`, but the bars show percentages instead of counts: of all rows, or within each `xVar` value when there is a `colorVar`. | `xVar` |
| `scatterPlot` | Points of `yVar` against `xVar`, optionally coloured by `colorVar`. | `xVar`, `yVar` |
| `boxPlot` | Distributions of a quantitative or temporal variable, by the groups of the other. | `xVar`, `yVar`, and `xType` or `yType` |
| `histogramPlot` | Counts of `xVar`'s values in bins. | `xVar`, and `xType` `"quantitative"` or `"temporal"` (for the latter, also `xTimeUnit`) |

Arguments common to all of them:

- **Variables:** `xVar`, `yVar`, `colorVar`, each the name of a column of the
  plot's dataset.
- **For each variable** (shown for `x`; the same with `y` and `color`):
  - `xType`: `"quantitative"`, `"temporal"`, `"ordinal"` or `"nominal"`;
  - `xTitle`: the axis or legend title (default: the column name);
  - `xLabels`: labels to show instead of some values, e.g.
    `{ "Sydney Social Dialect Survey (SSDS)": "SSDS" }`;
  - `xTimeUnit`: for temporal data, the unit to show, e.g. `"year"`;
  - `xTooltipTitle`, `xTooltipTimeUnit`: the same, for the tooltip.
- **`palette`:** the colours for `colorVar`: a
  [Vega scheme](https://vega.github.io/vega/docs/schemes/) name, a list of
  colours, or an object of colours by value.
- **`invalidValues`:** `"hide"` or `"show"` missing values.
- **`title`, `subtitle`:** the plot's own title, inside the plot.

Some functions take more:

- `barPlotCount`, `barPlotPercent`: `sort` (`"ascending"`, `"descending"`,
  or a list of values to put first) and `stackBars` (`"side_by_side"`,
  `"stack"`, or for percentages `"stack_and_normalize"`).
- `boxPlot`: `sort`, a list of values to put first.
- `histogramPlot`: `step`, the width of the bins.

The full documentation of each argument is in
[`lib/plots.js`](lib/plots.js). A column that a plot names but its dataset
doesn't have gives a warning on that plot.

## Custom specs

A `customSpec` is used as written; only its dataset's data is added:

- a **Vega-Lite** spec gets the data as `data.values` (keeping anything else
  in `data`, such as `format`);
- a **Vega** spec gets it in the entry of its `data` list whose `name` is the
  dataset's name. Without such an entry, the plot gets no data, with a
  warning. Other entries (derived data, lookup tables) are the spec's own.

The spec may not have data of its own where the dataset's data goes (in
`values` or `url` there): that is a config error. Put small data in a
`values` dataset instead.

Only the columns the spec mentions are embedded. Column mentions are recognized
in the following cases:

- a value in it is exactly the column's name, e.g. `"field": "year"` (also
  in `fold`, `groupby` and the like); or
- an expression refers to it, e.g. `datum.year`, `datum['year']` or
  `datum["year"]`.

For Vega-Lite specs, a `field` that is neither a column of the dataset nor
created in the spec (by an `as`, or by `fold`) gives a warning. Vega specs
aren't checked this way: their fields can come from several data sources.

A good start for a custom spec is the spec file of a plot made from a recipe
(see [Spec files](#spec-files)).

## Making plots

`preparePlots` makes every plot of a config. The code below uses the config
shown [above](#the-config), saved as `plots-config.json`. It needs
nothing downloaded: the config's `speakers` dataset is in memory as
`RepositoryObject`, so the code makes up a few rows under that name.

```js
import fs from "node:fs/promises";
import { preparePlots, plotHtml, plotScripts } from "ro-crate-plots";
import { readDatasetFiles } from "ro-crate-plots/node";

const config = JSON.parse(await fs.readFile("plots-config.json", "utf8"));

// The rows of `files` datasets, read relative to the config file (this
// config has none, but most real ones do): { files, problems }
const read = await readDatasetFiles(config, ".");

// The rows of `memory` datasets come from your program, under the names
// the config gives. Here, made-up rows: one per speaker
const memory = {
    RepositoryObject: [
        { dataset_name: "SSDS" },
        { dataset_name: "SSDS" },
        { dataset_name: "BCNT" },
    ],
};

const { plots, problems } = await preparePlots(config, {
    memory,
    files: read.files,
    problems: read.problems,
});
```

The options:

- `memory`: the rows of `memory` datasets, under the names the config
  gives; each is an array of rows. (For tables made by roctable, pass its
  tables as they are.)
- `files`: the rows of `files` datasets, under the paths the config gives,
  as `readDatasetFiles` returns them.
- `problems` (optional): why you couldn't get some rows, grouped like the
  rows, e.g. `{ memory: { "<name>": "<message>" }, files: { "<path>":
  "<message>" } }`. A plot whose dataset has no rows shows your message
  rather than "no rows were passed". `readDatasetFiles` returns its
  problems in this form.

(`values` datasets carry their own rows.)
- `columnWidth` (optional, default 400): plots spanning n columns are drawn
  n × `columnWidth` pixels wide (see [Page layout](#page-layout)).

`preparePlots` throws if the config is invalid. Otherwise it returns:

- `plots`: one result per plot, in `plotList` order, each with:
  - `label`, `id`, `title`, `span`, `datasetName`, `embedOptions`;
  - `spec`: the plot's spec, with its data embedded;
  - `specWithoutData`: the spec before the data is embedded;
  - `svg`: the static plot;
  - `warnings`: problems that didn't stop the plot;
  - `error`: why the plot couldn't be made, or `null`.
- `problems`: datasets whose data is missing or malformed. The plots using
  them have the error too.

If a plot fails, the others are still made. Draw the plots whose error is null;
how to show the errors and warnings is up to your page.

In the browser, the same code works without `readDatasetFiles`: read or
fetch the files yourself, and pass their rows in `files`, under the paths
the config gives.

### Putting plots on a page

Each plot's markup, and the page's scripts, come as strings:

```js
let body = "";
for (const plot of plots) {
    if (plot.error === null) {
        body += plotHtml(plot);   // the SVG, plus the spec as JSON
    }
}
body += await plotScripts();     // once, at the end of the body
```

`plotScripts` includes Vega's code in the page by default (about 830 KB), so
pages are interactive offline and make no requests elsewhere. With
`plotScripts({ vega: "cdn" })`, pages load Vega from jsDelivr instead, at
the exact versions that drew the SVGs; offline, plots then stay static.
Where scripts don't run, the SVGs stay.

### Page layout

ro-crate-plots knows nothing of page layout. It follows one rule: a plot 
spanning N columns is drawn N × `columnWidth` wide, less 38 px for the actions
menu when it has one. Giving each plot that much room, gaps and padding
included, is your page's CSS's job; on narrower screens, plots shrink to fit.

## The standalone dashboard

`renderTemplate` (in `ro-crate-plots/node`) makes one self-contained HTML
page with all the plots of a config file. Again with the config shown in
[The config](#the-config), saved as `plots-config.json`:

```js
import { renderTemplate } from "ro-crate-plots/node";

const { plots, problems } = await renderTemplate({
    configFile: "plots-config.json",
    outputHTML: "dashboard.html",
    // Made-up rows, as in Making plots
    memory: {
        RepositoryObject: [{ dataset_name: "SSDS" }, { dataset_name: "BCNT" }],
    },
});
```

`renderTemplate` gets the rows of `files` datasets itself, reading them
relative to the config file, and `values` datasets have theirs in the
config. Only the rows of `memory` datasets need passing in.

The options:

- `configFile`: the config file. It is only read, never written.
- `outputHTML` (default `dashboard.html`): the page to write.
- `memory`: the rows of `memory` datasets, under the names the config
  gives.
- `templateFile`: a [Nunjucks](https://mozilla.github.io/nunjucks/) template;
  the default is the package's `template.html`.
- `dumpSpecs`: a folder to write the [spec files](#spec-files) to.
- `vega` (default `"inline"`): `"inline"` or `"cdn"`, as for `plotScripts`.
- `columnWidth` (default 360): pixels per grid column.

It returns `{ plots, problems }`, as `preparePlots` does, for you to report.
The page shows each plot's error and warnings in its card.

## Spec files

To see the spec the library made for each plot, for example to start a
`customSpec` from it, ask for spec files: `dumpSpecs` in `renderTemplate`,
or `specFileList(plots)` to write them yourself. Here, `plots` and `fs` are
those of the code in [Making plots](#making-plots):

```js
import { specFileList } from "ro-crate-plots";

for (const file of specFileList(plots)) {
    await fs.writeFile(file.name, JSON.stringify(file.spec, null, 2));
}
```

There is one file per plot: `<id>.json`, or `plot-<n>.json` for a plot
without an id (these change when plots move, so give an id to a plot whose
file you keep).

The files hold the spec **without data**, naming the dataset instead, so
that they never leak the data by accident. In that form, a spec file can be
used as a `customSpec` as it is.

## Example

The example makes a dashboard of four plots of the
[Sydney Speaks](https://www.ldaca.edu.au/) metadata. Install the
dependencies, then make the example's data: this downloads the metadata
from the LDaCA portal and turns it into a table with roctable.

```bash
npm install
```

```bash
npm run prep_example_data
```

Then make the dashboard (`examples/example_dashboard.html`) and its spec
files (`examples/specs/`):

```bash
npm run render_examples
```

The config is `examples/config/plots-config.json`.

## Development

Run the tests:

```bash
npm test
```

Vega's browser code, with its licence notices, is in the generated
`lib/vegascripts.js`. After upgrading `vega`, `vega-lite` or `vega-embed`,
regenerate it (a test fails until you do):

```bash
npm run vendor-vega
```

Map plots (`lib/mapplots.js`) are not supported yet: a `specRecipe` naming
one gives the error "map plots are not supported yet".
