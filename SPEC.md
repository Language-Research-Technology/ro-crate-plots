# ro-crate-plots: design

This document records the design of ro-crate-plots: the decisions behind it
and the contracts its users rely on. How to use the library is in the
[README](README.md); this document adds the reasons and the details.

ro-crate-plots was reworked to serve ro-crate-static-site (ROCSS) and
collection2crate, which both build on its core. How they use it is
specified with that integration work, not here.

## 1. Principles

- **As simple as the use cases allow:** one obvious way to do each thing, a
  small public API, and nothing built before it's needed. Added complexity
  has to be justified by a requirement.
- **The library turns config and data into plots, and nothing else.** It
  does no reading or writing of its own (callers supply data and write
  files), and it knows nothing of page layout (§5, Sizing).
- **Browser-safe core:** everything in the main entry point runs in Node and
  the browser. Node-only code (reading files, the dashboard) is in
  `ro-crate-plots/node`.
- **Public functions validate the config; internal ones assume it's valid.**

## 2. Decisions

| Topic | Decision |
|---|---|
| Shared plotting core | Lives in ro-crate-plots, isomorphic (Node + browser). The collection2crate plots plugin and ROCSS both use it; no parallel implementations. |
| Option names | ro-crate-plots accepts only canonical names (e.g. `plotCardSpan`). No compatibility aliases — the library is not yet widely released. Migrating old plugin configs is the plugin's job. |
| Config file shape | The plots config object itself, no `plots` wrapper. |
| Datasets | Grouped by where the data is: `memory` (rows the calling program has, e.g. from roctable), `files` (CSV/JSON files), `values` (in the config). |
| Data handling | arquero is kept for reading CSV/JSON files, and for light transformations if they are added later. Cutting data down to a plot's columns is plain JavaScript (arquero's `select` takes columns from the first row only and throws on unknown columns). |
| Plot data | Each plot's spec embeds its own data, cut to the columns that plot uses, so every spec is self-contained (it works pasted into the Vega editor). A dataset used by several plots is repeated, each copy cut to its plot's columns. For `customSpec` plots, the columns kept are those the spec mentions (§3.2). |
| Generated specs | Never written back into any config. Embedded in the output; written to files only on explicit request (`dumpSpecs`, or `specFileList` for callers that write their own): one file per plot (`<id>.json`, or `plot-<n>.json`), from `specFileList(plots)`, **without data**: each plot's `specWithoutData`, built before the dataset's data is embedded (the dataset is referred to by name; a `customSpec` as written), so they can be reused as `customSpec`s and never leak data. `generatedSpec` is no longer a config field. |
| Plot display | Each plot is a static SVG rendered at build time, replaced in the browser by an interactive Vega view (vega-embed: tooltips, actions menu) once the scripts run. The SVG stays wherever scripts don't run (viewers that strip scripts, JavaScript off), shows at once, and is the durable archival form. |
| Plot markup | ro-crate-plots produces each plot's markup (`plotHtml`: the SVG plus the plot's own spec as JSON) and the page scripts (`plotScripts`: Vega plus a small client). The markup and the client that reads it live together. Page-makers (ROCSS, the dashboard) place these strings in their own layout. |
| Vega libraries | Inlined into pages with plots by default, so sites are interactive offline and make no third-party requests; a CDN option gives exact versions instead. ro-crate-plots ships Vega's browser code, with its licence notices, as a generated module, so nothing is copied and no caller locates files. |
| Map heatmaps | Not supported yet: `preparePlots` reports a map plot as "not supported yet". `lib/mapplots.js` stays in the repo, unused and unshipped, until it is rewritten for the core. |

## 3. Config

The config is described in the README. These rules complete it:

### 3.1 Datasets

- **Grouped by where the data is.** `datasets` has up to three groups,
  each mapping dataset names to what's needed to find the data:

  ```json
  "datasets": {
    "memory": { "speakers": "RepositoryObject" },
    "files": { "cleaned": "data/speakers-cleaned.csv" },
    "values": { "manual": [{ "group": "A", "n": 3 }] }
  }
  ```

  The group names say where the data is: in the calling program's memory,
  in files, or in the config. A dataset name may appear in one group only.
  Unknown groups are errors: a typo such as `"file"` would otherwise lose
  datasets silently.
- **The core does no reading.** The caller passes the rows in **under the
  name or path the config gives**: `memory` rows in the `memory` option of
  `preparePlots`, file rows in `files`. That one rule covers both, the
  config tells a reader what to pass, datasets naming the same rows or file
  share them, and roctable's tables, already named, can be passed as they
  are.
- **Naming, as decided:** "memory" was chosen over "table" (every dataset
  is a table), "supplied"/"provided"/"input" (every dataset is supplied by
  the user one way or another), "computed" (suggests the library computes
  it), "context" (clashes with RO-Crate's `@context`), "objects" (clashes
  with RO-Crate objects) and "variables" (clashes with plot variables). Two
  earlier designs were dropped: passing all data by dataset name (the
  names in the config then had no effect), and passing tables by name but
  files by dataset name (two rules).
- In Node, `readDatasetFiles(config, baseDir)` (`ro-crate-plots/node`) reads
  the files of `files` datasets, each once, and returns
  `{ files: { <path>: rows }, problems: { files: { <path>: message } } }`,
  ready to pass in. It uses `aq.loadCSV` / `aq.loadJSON` (`autoType: false`): CSV
  values stay strings and Vega parses them; JSON keeps its types.
  Browser callers read files their own way.
- A dataset name may be used by any number of plots. Its data is collected
  once, and each plot embeds the columns it uses (§2, Plot data).
- Possible later addition: an optional `transform` on a dataset (filters,
  derived columns) applied with arquero. Per-dataset options would need an
  object form in the groups, e.g. `"cleaned": { "file": "…", "transform":
  … }`, allowed next to the plain string.

### 3.2 Plots

| Field | Required | Notes |
|---|---|---|
| `id` | no | Unique; letters, digits, `-` and `_` only (ids become file names and HTML `id` attributes). The name other configs and templates use to refer to the plot (e.g. a site's featured plots). Never generated or stored: a plot without an id can't be referred to. Messages and logs label plots as `Plot <n>` (position from 1), plus the id when present — display only. Each plot's markup carries its own spec, so plots never need matching across files. |
| `title` | no | Card label; plots may also draw their own title from the spec. |
| `dataset.name` | yes | A key of `datasets`. |
| `specRecipe` | one of | `{ plotFunction, args }` — the plot described at a higher level than a spec: a plot function exported by ro-crate-plots and its arguments, from which the library makes the spec. (Formerly `makeSpec`; the old name is a config error naming the new one.) |
| `customSpec` | one of | Any Vega / Vega-Lite spec; takes precedence over `specRecipe`. Its dataset's data is embedded in it, keeping only the columns the spec mentions: a string in the spec equal to the column name (`field`, `fold`, `repeat`, `groupby`, …), or a reference in an expression (`datum.year`, `datum['year']`, `datum["year"]`). A Vega-Lite spec gets the data as `data.values`; a Vega spec gets it in the `data` entry named after the plot's dataset. A spec may not have data of its own there (`values` or `url`): that is a config error, as data comes only from `datasets` (small data goes in a `values` dataset). Other Vega `data` entries (derived data, lookup tables) are the spec's own. |
| `config` | no | Vega Embed options for this plot, overriding `globalConfig`. |
| `plotCardSpan` | no | 1, 2 or 3 grid columns (default 1). |

- **Fields of older configs are rejected,** each with a message saying what
  to do: a `{ "plots": ... }` wrapper, `generatedSpec` (no longer a field),
  and `makeSpec` (now `specRecipe`).
- **Validation messages say what is expected,** with an example where it
  helps, and all problems are reported together.

## 4. API

| Export | Contents |
|---|---|
| `.` (Node and browser) | `preparePlots`, `plotHtml`, `plotScripts`, `specFileList`, `validatePlotsConfig`, `plotLabel`, the plot functions. Must not import canvas, `fs`, or Nunjucks. |
| `./node` | `renderTemplate` (standalone dashboard), `readDatasetFiles(config, baseDir)`. |

The main entry point is one function:

```js
const { plots, problems } = await preparePlots(config, { memory, files, problems, columnWidth });
// memory: { <name in the config>: [ {row}, … ] } for `memory` datasets
// files: { <path in the config>: [ {row}, … ] } for `files` datasets
// problems (optional): { memory: { <name>: message }, files: { <path>: message } }
// columnWidth (optional, px): SVGs are drawn plotCardSpan × this wide (§5, Sizing)
// plots: [{ label, id, title, span, datasetName, specWithoutData, spec, svg, embedOptions, warnings, error }]
```

- It validates the config (throws if invalid), collects the datasets,
  builds the specs with their data embedded, and renders each plot to SVG.
- It does no reading: the caller passes in the rows of `memory` and
  `files` datasets, since only the caller knows how to get at them.
- The caller may also pass in why it couldn't get some rows, **grouped
  like the rows**, under the same names and paths; for a dataset without
  rows, the caller's message (e.g. `file "people.csv" was not found`) is
  reported instead of "no rows were passed". Rows and reasons thus go in
  the same way. (A list of `{ memory | file, message }` was considered: it
  is easier to concatenate, but looks like the returned problems while
  meaning something else.)
- The problems `preparePlots` returns are by dataset (`{ name, message }`),
  as plots refer to datasets: a file several datasets name is reported for
  each. In Node, `readDatasetFiles` returns `{ files, problems }`, so
  `preparePlots(config, read)` works, or `{ ...read, memory }` with rows in
  memory too.
- A plot whose spec was built but failed to render keeps its spec, for
  debugging; consumers show only plots without an `error`.
- `plots` are in `plotList` order; `id` only if the config gives one; `label`
  from `plotLabel`. One plot's failure never prevents others from rendering.
- Each `spec` is self-contained: its data is embedded, cut to the columns the
  plot uses — the `*Var` arguments of a `specRecipe` plot, or the columns a
  `customSpec` mentions (§3.2).
- Fields that a plot refers to but its dataset doesn't have (a `*Var`
  argument, or an encoding `field` not created in the spec by `as`) give a
  warning on that plot, e.g. `field "langauge" is not in dataset "items"`.
- `problems` lists datasets whose data is missing or malformed; the plots
  using them carry the error too.
- SVG rendering compiles Vega-Lite to Vega and uses
  `new vega.View(...).toSVG()` (no canvas needed).
- The stages (collecting datasets, spec building with data embedding, SVG
  rendering) are internal modules, tested directly but not exported.
- `@napi-rs/canvas` is a devDependency only: the unused `lib/mapplots.js`
  needs it, and the tests check the core never imports it.

Page output (§5):

```js
plotHtml(plot)                       // → '<div class="ro-crate-plot"><svg…>…</svg>
                                     //    <script type="application/json">{spec, embedOptions}</script></div>'
await plotScripts({ vega: "inline" }) // → Vega (inline or CDN tags) + the client, once per page with plots
```

Both return strings and run in Node and the browser. `plotHtml` is for plots
without an `error` (it returns `""` otherwise); page-makers show errors and
warnings in their own layout.

## 5. Interactive view and Vega delivery

### Page markup

```html
<div class="ro-crate-plot">
  <svg …>…</svg>
  <script type="application/json">{"spec": {…}, "embedOptions": {…}, "menuWidth": 38}</script>
</div>
```

- Each plot carries its own spec (with its data) and embed options, so there
  is no shared data file, page global or index matching, and it works from
  `file://`. A plot shown on two pages (featured and in the Plots view)
  carries its spec twice.
- `<` in the JSON is written as `\u003c`, so `</script>` can't end it early.

### Client

A short script (`plotsClient` in `lib/plothtml.js`), written into the page by
`plotScripts` after Vega. If `vegaEmbed` didn't load, it does nothing. For
each `.ro-crate-plot`: parse its JSON, put a target box in the static SVG's
place (see Sizing), hide the SVG, and call
`vegaEmbed(target, spec, { renderer: "svg", ...embedOptions })`. On success
the SVG is removed; on failure the target is removed, the SVG shown again,
and the error logged.

- **Hidden views:** plots in a view hidden by CSS (ROCSS's Plots view) have no
  size at load. The client embeds each plot when it first becomes visible
  (`IntersectionObserver`), so no resizing is needed afterwards.
- **The swap is instant.** A crossfade was tried and dropped: the two
  overlapping layouts looked like several size changes.

### Sizing

The static SVG and the interactive view must have the same size and the same
text and mark sizes, or the swap jumps.

- **Drawing width:** a spec built by ro-crate-plots asks for its container's
  size (`width`/`height: "container"`, `autosize: fit`). There is no container
  at build time, so `renderSvg(spec, width)` replaces them: height 300 px,
  width = `plotCardSpan × columnWidth`, less the strip vega-embed keeps for
  its menu. A spec with its own fixed
  size keeps it.
- **Menu strip:** vega-embed pads a plot with its "…" menu by 38 px on the
  right (`.vega-embed.has-actions { padding-right: 38px }`). `menuWidth(
  embedOptions)` mirrors its rule: 38 unless `actions` is `false` or the
  embed options replace vega-embed's stylesheet (`defaultStyle`); an object of
  actions, even all off, still gets the strip. A test fails if a vega-embed
  upgrade changes the 38 px.
- **Static plot:** shown at its drawn size, never enlarged, and only shrunk
  to fit a narrower card (`max-width: calc(100% - <strip>px); height: auto`),
  leaving the menu's strip free.
- **Interactive view:** its box gets `max-width` = SVG width + strip and the
  SVG's displayed height, and Vega draws in it at its usual sizes. It is
  never scaled with CSS, which would put pointer positions (tooltips,
  brushing) off.
- **Known limit:** in Node, Vega can't measure text (no canvas) and estimates
  label widths, so label spacing and the exact plot area can differ slightly
  from the browser's. Measuring with a font-width table was rejected, as
  sites and specs can change the font.
- **Layout belongs to the page.** ro-crate-plots turns config and data into
  plots and knows nothing of page layout. Its one rule: a plot spanning n
  columns is drawn `n × columnWidth` wide (less the menu), with
  `preparePlots(config, { columnWidth })` (default 400). Giving each plot
  that much room is the page's CSS's job (gaps and padding included). The
  dashboard uses fixed-width grid columns, with `renderTemplate` giving the
  same width to `preparePlots` and to the template's CSS; on narrow screens
  the grid collapses to one column and plots shrink to fit. ROCSS does the
  same with its own grid.

### Vega's code

| File | Minified | Gzipped |
|---|---|---|
| `vega@6.4.0/build/vega.min.js` | 521 KB | 180 KB |
| `vega-lite@6.4.3/build/vega-lite.min.js` | 251 KB | 80 KB |
| `vega-embed@7.x/build/vega-embed.min.js` | ~60 KB | ~21 KB |

- **Generated module:** `npm run vendor-vega` (`scripts/vendor-vega.js`)
  reads the three minified files from the installed packages and writes
  `lib/vegascripts.js`, committed and regenerated when Vega is upgraded. It
  exports `VEGA_LICENSES` (a template literal, readable; its header names
  the versions) and `VEGA_CODE` (one line per build, joined with `;\n`). A
  test checks that the file equals `moduleText()`, a fresh generator run from
  the installed packages, so a Vega upgrade without regenerating fails. It is an ordinary module, so it imports the same way in Node,
  browsers and Vite (no file paths, no `?raw`). `plotScripts` loads it with
  `await import()` only when inlining.
- **Finding the files:** `vega` and `vega-lite` have `exports` maps that block
  deep paths (`vega/build/vega.min.js`, even `vega/package.json`). The
  generator finds each package directory the way Node does, walking up
  through `node_modules` directories, and reads files by path.
- **Licences:** the minified files carry no notices. All code involved is
  permissive (Vega packages BSD-3-Clause; most `d3-*` ISC; a few MIT;
  `robust-predicates` Unlicense; `tslib` 0BSD), and BSD-3, ISC and MIT all
  require keeping the notice with every copy. Standard practice is legal
  comments (`/*!`), kept inline or written to a notices file. The generator
  copies each package's licence file verbatim (`/^licen[cs]e/i`), labels it
  with its source file, and lists each identical text once with all the
  packages that share it (one per line), in one `/*! … */` comment per text
  before the code. It writes nothing of its own into a notice: it fails
  instead (a package with no licence file, `*/` or `</script` in a licence
  text). A test checks every licence file appears verbatim. CDN mode
  redistributes nothing.
- **`</script` inside the code** would end an inline script early. The current
  files contain none; the generator escapes it anyway (`<\/script`).
- **`inline`** (default): about 830 KB per page with plots — at most two pages
  per site (landing page, Plots page), one in single-page builds.
- **`cdn`:** three `<script src="https://cdn.jsdelivr.net/npm/…@<version>/…">`
  tags at exact versions, from `vega.version`, `vegaLite.version` and
  vega-embed's exported `version` at runtime, so they always match the Vega
  that drew the static SVGs and pages don't change over time (no major-only
  URLs). Offline, plots stay static SVGs.
- Any other `vega` value is an error naming the available ones.

### Possible later optimisation (to verify)

Compile Vega-Lite → Vega at build time and ship only `vega` plus a tooltip
handler (~520 KB / 180 KB gz instead of ~830 KB). Loses vega-embed's actions
menu unless vega-embed works without vega-lite; the installed vega-tooltip has
no UMD build, so it would need bundling.

## 6. Not supported yet

- Map heatmaps (need native canvas, and network access for map tiles at
  build time; will be an explicit opt-in, with a tile cache and
  attribution).
- `<title>` hover text in static SVGs, for viewers without JavaScript.
- Dataset `transform`s (filters, derived columns).
- Vega-Lite's compile warnings are silenced in `renderSvg` (the browser
  shows them when the plot is embedded). They could be collected as plot
  warnings for `customSpec` plots, if users ask.
