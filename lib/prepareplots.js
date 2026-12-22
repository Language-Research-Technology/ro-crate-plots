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
 * The config's `datasets` groups the datasets by where their data is:
 *
 * + `memory` -- in the calling program's memory, e.g. tables roctable made
 *   from the RO-Crate: `{ "<dataset>": "<name>" }`;
 * + `files` -- in .csv or .json files: `{ "<dataset>": "<file>.csv" }`;
 * + `values` -- written in the config: `{ "<dataset>": [ ... ] }`.
 *
 * Whatever its group, a dataset's data is an Array of row objects, each
 * mapping column names to values (`[ { "year": "2001", "count": 3 }, ... ]`).
 *
 * This module does no reading of any kind: it runs in Node and in the
 * browser, and only the caller knows how to get at memory and files. The
 * caller passes the rows in under the name or path the config gives:
 * `memory` rows in the `memory` option, file rows in `files` (in Node,
 * `readDatasetFiles` in `readfiles.js` reads them).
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
import { findDataset, isObject, isVegaSpec } from "./utils.js";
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
 * @param {Object} supplied - What the caller passed in (see
 *   `collectDatasets`)
 * @param {Object<string, Array.<Object>>} supplied.memory - Rows of `memory`
 *   datasets, under the names the config gives
 * @param {Object<string, Array.<Object>>} supplied.files - Rows of `files`
 *   datasets, under the paths the config gives
 * @param {Object} supplied.problems - Why the caller couldn't get some
 *   rows, grouped like the rows: `{ memory: { <name>: message },
 *   files: { <path>: message } }`
 * @returns {Array.<Object>} The dataset's data
 * @throws {Error} If the data is missing or malformed
 */
function collectDataset(config, name, supplied) {
    const { group, source } = findDataset(config, name);

    // values: the rows are in the config
    if (group === "values") {
        checkFormat(source, "'values'");
        return(source);
    }

    // memory and files: the caller passes the rows in, and any problems
    // getting them, under the name or path the config gives, in the group
    // of the same name. Datasets naming the same rows share them.
    let passed;
    let problems;
    if (group === "memory") {
        passed = supplied.memory;
        problems = supplied.problems.memory || {};
    } else {
        passed = supplied.files;
        problems = supplied.problems.files || {};
    }
    const where = `in '${group}' under "${source}"`;

    // No rows: give the caller's reason if it has one (e.g. a file that
    // couldn't be read), as it says more than that the rows are missing
    if (!Object.hasOwn(passed, source)) {
        if (Object.hasOwn(problems, source)) {
            throw new Error(problems[source]);
        }
        throw new Error(`no rows were passed ${where}`);
    }

    checkFormat(passed[source], `the rows passed ${where}`);
    return(passed[source]);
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
 * @param {Object} [supplied] - What the caller passed in
 * @param {Object<string, Array.<Object>>} [supplied.memory={}] - Rows of
 *   `memory` datasets, under the names the config gives
 * @param {Object<string, Array.<Object>>} [supplied.files={}] - Rows of
 *   `files` datasets, under the paths the config gives
 * @param {Object} [supplied.problems={}] - Why the caller couldn't get some
 *   rows (e.g. from `readDatasetFiles`), grouped like the rows:
 *   `{ memory: { <name>: message }, files: { <path>: message } }`; for a
 *   dataset without rows, the message is used instead of "no rows were
 *   passed". Problems no plot's dataset refers to
 *   are ignored.
 * @returns {{datasets: Object<string, Array.<Object>>,
 *   problems: Array.<{name: string, message: string}>}} Data keyed by dataset
 *   name, and a problem for each dataset whose data is missing or malformed
 *   (such datasets are absent from `datasets`).
 */
export function collectDatasets(config, {
    memory = {},
    files = {},
    problems: suppliedProblems = {}
} = {}) {
    const supplied = { memory, files, problems: suppliedProblems };
    const datasets = {};
    const problems = [];

    for (const name of getReferencedDatasets(config)) {
        try {
            datasets[name] = collectDataset(config, name, supplied);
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
 * Rows and problems are passed in the same way: grouped as in the config's
 * `datasets`, under the names and paths it gives. The problems returned are
 * by dataset instead, as plots refer to datasets.
 *
 * In Node, `readDatasetFiles` returns `{ files, problems }`, ready to pass
 * in: `preparePlots(config, read)`, or `{ ...read, memory }` with rows in
 * memory too (merge `problems` yourself if you have some of your own).
 *
 * @param {Object} config - Plots config
 * @param {Object} [options]
 * @param {Object<string, Array.<Object>>} [options.memory={}] - Rows of
 *   `memory` datasets (e.g. tables made by roctable), under the names the
 *   config gives
 * @param {Object<string, Array.<Object>>} [options.files={}] - Rows of
 *   `files` datasets, under the paths the config gives
 * @param {Object} [options.problems={}] - Why the caller couldn't get some
 *   rows (e.g. a file that couldn't be read), grouped like the rows:
 *   `{ memory: { <name>: message }, files: { <path>: message } }`; the
 *   messages are reported for the datasets concerned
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
    memory = {},
    files = {},
    problems: suppliedProblems = {},
    columnWidth = DEFAULT_COLUMN_WIDTH
} = {}) {
    // Later stages rely on a validated config and column width
    const validConfig = validatePlotsConfig(config);
    if (typeof columnWidth !== "number" || !(columnWidth > 0)) {
        throw new Error("'columnWidth' must be a positive number");
    }

    // Collect the data and build the specs
    const collected = collectDatasets(validConfig, {
        memory,
        files,
        problems: suppliedProblems
    });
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
