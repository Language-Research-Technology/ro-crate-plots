/**
 * @fileoverview Preparing the plots of a plots config: from config and data
 * to a spec and a static SVG for each plot.
 *
 * `preparePlots` runs the whole pipeline:
 *
 * 1. Validate the config (`validateconfig.js`); an invalid config throws.
 * 2. Collect the data of the datasets the plots use (below).
 * 3. Build each plot's spec with its data embedded (`buildspecs.js`).
 * 4. Render each spec to SVG (below).
 *
 * Each dataset in the config's `datasets` is one of three types:
 *
 * + `{ "table": "<name>" }` -- a table, e.g. produced from the RO-Crate by
 *   roctable.
 * + `{ "path": "<file>.csv" }` or `.json` -- a file.
 * + `{ "values": [ ... ] }` -- data written directly into the config.
 *
 * Whatever its type, a dataset's data is an Array of row objects, each
 * mapping column names to values (`[ { "year": "2001", "count": 3 }, ... ]`).
 *
 * This module does no reading of any kind: it runs in Node and in the
 * browser, and only the caller knows where tables and files come from. For
 * `table` and `path` datasets, the caller reads the data and supplies it,
 * keyed by dataset name (in Node, `readDatasetFiles` in `readfiles.js` reads
 * `path` datasets). `values` datasets are taken from the config.
 *
 * Nothing that goes wrong with one dataset or plot stops the others: a
 * dataset whose data is missing or malformed is reported as a problem, and a
 * plot that can't be built or rendered carries its own `error`.
 *
 * @author Anton Malko
 * @author Claude Opus 5.5 (Anthropic)
 */

import * as vega from "vega";
import * as vegaLite from "vega-lite";
import { validatePlotsConfig } from "./validateconfig.js";
import { buildSpecs } from "./buildspecs.js";
import { isObject, isVegaSpec } from "./utils.js";
import { menuWidth } from "./plothtml.js";

// Size used where a spec asks for its container's size: there is no container
// when rendering headlessly. A plot is drawn `plotCardSpan` × the column
// width wide, less the width vega-embed's menu takes (see `menuWidth`); the
// caller may give the column width (`columnWidth`), and fitting cards to it
// is the page's job. Pages show the SVG at this size, and the interactive
// view takes the same size, so the two match (both only shrink to fit a
// narrower card).
const DEFAULT_COLUMN_WIDTH = 400;
const DEFAULT_HEIGHT = 300;

// =============================================================================
//  COLLECTING DATASETS
// =============================================================================

/**
 * Check that a dataset's data has the expected format: an Array of row
 * objects
 *
 * @param {*} values - Data to check
 * @param {string} what - What the data is, to start the error message with
 * @throws {Error} If the format is wrong
 */
function checkFormat(values, what) {
    if (!Array.isArray(values)) {
        throw new Error(`${what} must be an array of rows`);
    }

    const badIndex = values.findIndex((row) => !isObject(row));
    if (badIndex !== -1) {
        throw new Error(`${what} row ${badIndex + 1} is not an object ` +
                        "(each row must be an object mapping column names " +
                        "to values)");
    }
}

/**
 * Collect the data of one dataset
 *
 * @param {Object} config - Validated plots config
 * @param {string} name - Dataset name
 * @param {Object<string, Array.<Object>>} data - Data supplied by the caller,
 *   keyed by dataset name
 * @param {Array.<{name: string, message: string}>} suppliedProblems -
 *   Problems the caller had getting data
 * @returns {Array.<Object>} The dataset's data
 * @throws {Error} If the data is missing or malformed
 */
function collectDataset(config, name, data, suppliedProblems) {
    const dataset = config.datasets[name];

    // values: the data is in the config
    if (Object.hasOwn(dataset, "values")) {
        checkFormat(dataset.values, "'values'");
        return(dataset.values);
    }

    // table or path: the data is supplied by the caller
    const source = Object.hasOwn(dataset, "table") ?
        `table "${dataset.table}"` : `file "${dataset.path}"`;

    // No data: give the caller's reason if it has one (e.g. a file that
    // couldn't be read), as it says more than that the data is missing
    if (!Object.hasOwn(data, name)) {
        const supplied = suppliedProblems.find(
            (problem) => problem.name === name
        );
        if (supplied) {
            throw new Error(supplied.message);
        }
        throw new Error(`no data was supplied (${source})`);
    }

    checkFormat(data[name], `the data supplied (${source})`);
    return(data[name]);
}

/**
 * Names of the datasets referenced by at least one plot, in the order they
 * first appear in the plot list
 *
 * @param {Object} config - Validated plots config
 * @returns {string[]} Dataset names
 */
export function getReferencedDatasets(config) {
    return([...new Set(config.plotList.map((plot) => plot.dataset.name))]);
}

/**
 * Collect the data of the datasets referenced by the plots in a plots config
 *
 * Only datasets referenced by at least one plot are collected. The data is
 * not copied, so callers should not modify it.
 *
 * Internal: called only by `preparePlots`, after it has validated the config
 * with `validatePlotsConfig`, so the config is assumed valid here.
 *
 * @param {Object} config - Validated plots config
 * @param {Object<string, Array.<Object>>} [data={}] - Data of the `table`
 *   and `path` datasets, keyed by dataset name
 * @param {Array.<{name: string, message: string}>} [suppliedProblems=[]] -
 *   Problems the caller had getting data (e.g. from `readDatasetFiles`); for
 *   a dataset without data, its message is used instead of "no data was
 *   supplied". Problems for datasets no plot uses are ignored.
 * @returns {{datasets: Object<string, Array.<Object>>,
 *   problems: Array.<{name: string, message: string}>}} Data keyed by dataset
 *   name, and a problem for each dataset whose data is missing or malformed
 *   (such datasets are absent from `datasets`).
 */
export function collectDatasets(config, data = {}, suppliedProblems = []) {
    const datasets = {};
    const problems = [];

    for (const name of getReferencedDatasets(config)) {
        try {
            datasets[name] = collectDataset(config, name, data,
                                            suppliedProblems);
        } catch (error) {
            problems.push({ name, message: error.message });
        }
    }

    return({ datasets, problems });
}

// =============================================================================
//  RENDERING SVG
// =============================================================================

/**
 * Render a plot spec to SVG, without a browser
 *
 * The SVG is shown in a plot card until the interactive view replaces it, and
 * stays when JavaScript is off or the interactive view fails.
 *
 * @param {Object} spec - Vega or Vega-Lite spec, with its data embedded
 * @param {number} [width=400] - Width used where the spec asks for its
 *   container's width
 * @returns {Promise<string>} SVG text, starting with "<svg"
 * @throws {Error} If Vega or Vega-Lite can't render the spec
 */
export async function renderSvg(spec, width = DEFAULT_COLUMN_WIDTH) {
    // Work on a deep copy: Vega tags the data rows it reads, and container
    // sizes are replaced below
    const sizedSpec = structuredClone(spec);
    if (sizedSpec.width === "container") {
        sizedSpec.width = width;
    }
    if (sizedSpec.height === "container") {
        sizedSpec.height = DEFAULT_HEIGHT;
    }

    // Compile Vega-Lite to Vega, without the compiler's console warnings (a
    // library shouldn't print; the browser shows them when the plot is
    // embedded)
    let vegaSpec = sizedSpec;
    if (!isVegaSpec(sizedSpec)) {
        const silent = vega.logger(vega.None);
        vegaSpec = vegaLite.compile(sizedSpec, { logger: silent }).spec;
    }

    // Render headlessly; always release the view, even if rendering fails.
    // Vega's own logging is off: a failure reaches the caller as an error.
    const view = new vega.View(vega.parse(vegaSpec), {
        renderer: "none",
        logLevel: vega.None,
    });
    try {
        return(await view.toSVG());
    } finally {
        view.finalize();
    }
}

// =============================================================================
//  PREPARING PLOTS
// =============================================================================

/**
 * Prepare the plots from a plots config: validate it, collect the data, build
 * each plot's spec with its data embedded, and render each spec to SVG
 *
 * Neither the config nor the supplied data are changed.
 *
 * The options have the same shape as the result of `readDatasetFiles`, so in
 * Node `preparePlots(config, await readDatasetFiles(config, baseDir))` works
 * when there are no `table` datasets; otherwise add the tables to `data`.
 *
 * @param {Object} config - Plots config
 * @param {Object} [options]
 * @param {Object<string, Array.<Object>>} [options.data={}] - Data of the
 *   `table` and `path` datasets, keyed by dataset name
 * @param {Array.<{name: string, message: string}>} [options.problems=[]] -
 *   Problems the caller had getting data (e.g. a file that couldn't be
 *   read); their messages are reported for those datasets
 * @param {number} [options.columnWidth=400] - Width in pixels per column a
 *   plot spans: each SVG is drawn `plotCardSpan` × this wide, less the width
 *   of vega-embed's menu. The page gives each plot at least that much room,
 *   so it isn't shrunk.
 * @returns {Promise<{plots: Array.<Object>,
 *   problems: Array.<{name: string, message: string}>}>}
 *   `plots`: one result per plot, in `plotList` order, as from `buildSpecs`
 *   plus `svg` (a string, or null when the plot has an error). A plot whose
 *   spec was built but failed to render keeps its spec, for debugging; show
 *   only plots without an error.
 *   `problems`: datasets whose data is missing or malformed; the plots using
 *   them carry the error too.
 * @throws {Error} If the config is invalid (see `validatePlotsConfig`), or
 *   `columnWidth` isn't a positive number
 */
export async function preparePlots(config, {
    data = {},
    problems: suppliedProblems = [],
    columnWidth = DEFAULT_COLUMN_WIDTH
} = {}) {
    // Later stages rely on a validated config and column width
    const validConfig = validatePlotsConfig(config);
    if (typeof columnWidth !== "number" || !(columnWidth > 0)) {
        throw new Error("'columnWidth' must be a positive number");
    }

    // Collect the data and build the specs
    const collected = collectDatasets(validConfig, data, suppliedProblems);
    const plots = buildSpecs(validConfig, collected);

    // Render each built spec, as wide as the columns it spans less its menu;
    // a render failure becomes the plot's error
    for (const plot of plots) {
        plot.svg = null;
        if (plot.error !== null) {
            continue;
        }
        try {
            const width = columnWidth * plot.span -
                          menuWidth(plot.embedOptions);
            plot.svg = await renderSvg(plot.spec, width);
        } catch (error) {
            plot.error = error.message;
        }
    }

    return({ plots, problems: collected.problems });
}
