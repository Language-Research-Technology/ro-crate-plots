/**
 * @fileoverview Validation of the plots config.
 *
 * The plots config describes datasets and plots only -- not how a site or
 * dashboard arranges them. A config file contains this object directly (no
 * `{ "plots": ... }` wrapper):
 *
 * {
 *   "datasets": { "<name>": { "table" | "path" | "values": ... } },
 *   "globalConfig": { ...Vega Embed options... },
 *   "plotList": [ { "id", "dataset": { "name" }, "specRecipe" | "customSpec",
 *                   "config", "plotCardSpan", "title" } ]
 * }
 *
 * Validation is structural: it checks the shape of the config, not whether
 * plotting functions exist or datasets can be loaded -- those are reported
 * per plot when the plots are built.
 *
 * @author Anton Malko
 * @author Claude Opus 5.5 (Anthropic)
 */

import { isObject, isVegaSpec, vegaDataEntry } from "./utils.js";

const DATASET_TYPES = ["table", "path", "values"];
const PLOT_CARD_SPANS = [1, 2, 3];

// Plot ids become file names (spec files) and HTML id attributes (plot cards),
// so they are limited to characters that are safe in both
const PLOT_ID_PATTERN = /^[A-Za-z0-9_-]+$/;

// =============================================================================
//  HELPER FUNCTIONS
// =============================================================================

function isNonEmptyString(value) {
    return(typeof value === "string" && value.trim() !== "");
}

/**
 * A human-readable label for a plot, for messages and logs
 *
 * Plots are numbered from 1 by their position in `plotList`; the plot's id is
 * added when it has one, e.g. 'Plot 3 ("speakers-by-dataset")'. The label is
 * for display only and is never stored in the config or used as an id.
 *
 * @param {Object} plot - Plot entry
 * @param {number} index - Position of the plot in `plotList` (from 0)
 * @returns {string} Label
 */
export function plotLabel(plot, index) {
    if (isObject(plot) && isNonEmptyString(plot.id)) {
        return(`Plot ${index + 1} ("${plot.id}")`);
    }
    return(`Plot ${index + 1}`);
}

/**
 * Where a `customSpec` has data of its own, in the place where the plot's
 * dataset's data goes: Vega-Lite `data.values` or `data.url`, or the `values`
 * or `url` of the Vega `data` entry named after the dataset. Other Vega
 * `data` entries (derived data, small lookup tables) are the spec's own
 * business.
 *
 * @param {Object} spec - The plot's `customSpec`
 * @param {string} datasetName - Name of the plot's dataset
 * @returns {(string|null)} Where the data is, for a message; null if none
 */
function customSpecOwnData(spec, datasetName) {
    // The place where the dataset's data goes: the Vega `data` entry named
    // after the dataset, or the Vega-Lite `data` object
    let place;
    if (isVegaSpec(spec)) {
        place = vegaDataEntry(spec, datasetName);
    } else if (isObject(spec.data)) {
        place = spec.data;
    }
    if (place === undefined) {
        return(null);
    }

    // Data already in that place
    for (const key of ["values", "url"]) {
        if (place[key] !== undefined) {
            if (isVegaSpec(spec)) {
                return(`'${key}' in data entry "${datasetName}"`);
            }
            return(`data.${key}`);
        }
    }
    return(null);
}

/**
 * Whether a plot has a `customSpec` to use
 *
 * A non-empty `customSpec` takes precedence over `specRecipe`; an empty one
 * (`{}`) counts as none.
 *
 * @param {Object} plot - Plot entry
 * @returns {boolean} True if the plot has a non-empty `customSpec`
 */
export function hasCustomSpec(plot) {
    return(isObject(plot.customSpec) && Object.keys(plot.customSpec).length > 0);
}

/**
 * Check one dataset entry, adding any problems to `problems`
 *
 * @param {string} name - Dataset name (key in `datasets`)
 * @param {*} dataset - Dataset entry
 * @param {string[]} problems - List of problems to add to
 */
function checkDataset(name, dataset, problems) {
    const where = `datasets["${name}"]`;

    if (!isObject(dataset)) {
        problems.push(`${where} must be an object saying where the data ` +
                      'comes from: { "table": ... }, { "path": ... } or ' +
                      '{ "values": [...] }');
        return;
    }

    // Exactly one type of dataset
    const datasetTypes = DATASET_TYPES.filter(
        (type) => Object.hasOwn(dataset, type)
    );
    if (datasetTypes.length !== 1) {
        let found = "none";
        if (datasetTypes.length > 0) {
            found = datasetTypes.join(", ");
        }
        problems.push(`${where} must have exactly one of 'table', 'path' or ` +
                      `'values' (found ${found})`);
        return;
    }

    if (datasetTypes[0] === "table" && !isNonEmptyString(dataset.table)) {
        problems.push(`${where}.table must be the name of a table ` +
                      "supplied with the data");
    }

    if (datasetTypes[0] === "path") {
        const path = dataset.path;
        if (typeof path !== "string" || !/\.(csv|json)$/i.test(path)) {
            problems.push(`${where}.path must be a path to a .csv or .json file`);
        }
    }

    if (datasetTypes[0] === "values" && !Array.isArray(dataset.values)) {
        problems.push(`${where}.values must be an array of rows, ` +
                      'e.g. [{ "year": 2020 }, ...]');
    }
}

/**
 * Check one plot entry, adding any problems to `problems`
 *
 * @param {*} plot - Plot entry
 * @param {number} index - Position of the plot in `plotList`
 * @param {Object} datasets - The config's `datasets` (or {} if invalid)
 * @param {Set<string>} seenIds - Plot ids seen so far, to detect duplicates
 * @param {string[]} problems - List of problems to add to
 */
function checkPlot(plot, index, datasets, seenIds, problems) {
    const where = plotLabel(plot, index);

    if (!isObject(plot)) {
        problems.push(`${where} must be an object with the plot's ` +
                      "settings ('dataset', 'specRecipe' or " +
                      "'customSpec', ...)");
        return;
    }

    // Optional id: if given, letters, digits, "-" and "_" only, and unique in
    // the list
    if (plot.id !== undefined) {
        if (typeof plot.id !== "string" || !PLOT_ID_PATTERN.test(plot.id)) {
            problems.push(`${where}: 'id', if given, must be letters, ` +
                          "digits, '-' or '_' only");
        } else if (seenIds.has(plot.id)) {
            problems.push(`${where}: duplicate id`);
        }
        seenIds.add(plot.id);
    }

    // Dataset
    if (!isObject(plot.dataset) || !isNonEmptyString(plot.dataset.name)) {
        problems.push(`${where}: 'dataset' must name one of the config's ` +
                      'datasets, as { "name": "<dataset name>" }');
    } else if (!Object.hasOwn(datasets, plot.dataset.name)) {
        problems.push(`${where}: dataset "${plot.dataset.name}" is not ` +
                      "defined in 'datasets'");
    }

    // Spec source: a plot needs a `specRecipe` or a non-empty `customSpec`.
    // It may have both (the `customSpec` is then used; see `hasCustomSpec`),
    // and whichever it has must be well-formed.

    // At least one of them. (A plot with the old 'makeSpec' instead gets the
    // message about that, below.)
    if (plot.specRecipe === undefined && !hasCustomSpec(plot) &&
        !Object.hasOwn(plot, "makeSpec")) {
        problems.push(`${where}: needs either 'specRecipe' or a non-empty ` +
                      "'customSpec'");
    }

    // A customSpec, if given, is an object
    if (plot.customSpec !== undefined && !isObject(plot.customSpec)) {
        problems.push(`${where}: 'customSpec' must be a Vega or Vega-Lite ` +
                      "spec, written as a JSON object");
    }

    // A specRecipe, if given, names a plot function and has arguments
    if (plot.specRecipe !== undefined) {
        if (!isObject(plot.specRecipe)) {
            problems.push(`${where}: 'specRecipe' must be an object of the ` +
                          'form { "plotFunction": ..., "args": { ... } }');
        } else {
            if (!isNonEmptyString(plot.specRecipe.plotFunction)) {
                problems.push(`${where}: 'specRecipe.plotFunction' must be ` +
                              "the name of a plot function, " +
                              'e.g. "barPlotCount"');
            }
            if (!isObject(plot.specRecipe.args)) {
                problems.push(`${where}: 'specRecipe.args' must be an ` +
                              "object of the plot function's arguments, " +
                              'e.g. { "xVar": "language" }');
            }
        }
    }

    // A customSpec gets its data from the plot's dataset only: data of its
    // own belongs in a `values` dataset
    if (hasCustomSpec(plot) && isObject(plot.dataset)) {
        const ownData = customSpecOwnData(plot.customSpec, plot.dataset.name);
        if (ownData !== null) {
            problems.push(`${where}: 'customSpec' must not contain its own ` +
                          `data (${ownData}); put the data in a 'values' ` +
                          "dataset");
        }
    }

    // Fields from older configs
    if (Object.hasOwn(plot, "makeSpec")) {
        problems.push(`${where}: 'makeSpec' is now called 'specRecipe'; ` +
                      "rename it");
    }

    if (Object.hasOwn(plot, "generatedSpec")) {
        problems.push(`${where}: 'generatedSpec' is no longer a config ` +
                      "field; remove it (generated specs can be written to " +
                      "a separate file instead)");
    }

    // Optional fields
    if (plot.config !== undefined && !isObject(plot.config)) {
        problems.push(`${where}: 'config' must be an object of Vega Embed ` +
                      'options, e.g. { "actions": false }');
    }

    if (plot.plotCardSpan !== undefined &&
        !PLOT_CARD_SPANS.includes(plot.plotCardSpan)) {
        problems.push(`${where}: 'plotCardSpan' must be 1, 2 or 3`);
    }

    if (plot.title !== undefined && typeof plot.title !== "string") {
        problems.push(`${where}: 'title' must be a string (the heading ` +
                      "shown above the plot)");
    }
}

// =============================================================================
//  VALIDATION
// =============================================================================

/**
 * Validate a plots config and return a normalised copy
 *
 * All problems are collected and reported together, rather than stopping at
 * the first one. Unknown fields are kept, so that configs written for newer
 * versions of the library are not stripped. The input is not modified.
 *
 * Normalisation: `globalConfig` defaults to {}, and each plot's `plotCardSpan`
 * defaults to 1.
 *
 * A plot's `id` is optional and is never generated: it is the name other
 * configs and templates use to refer to the plot (e.g. featured plots in a
 * site config), so it must come from the user to stay stable when plots are
 * reordered. A plot without an id can't be referred to.
 *
 * @param {Object} config - Plots config
 * @returns {Object} Validated and normalised copy of the config
 * @throws {Error} If the config is invalid. The error message lists every
 *   problem; the same list is available as `error.problems` (Array of strings).
 */
export function validatePlotsConfig(config) {
    const problems = [];

    if (!isObject(config)) {
        problems.push("the config must be an object with 'datasets' and " +
                      "'plotList'");
    } else {
        if (Object.hasOwn(config, "plots")) {
            problems.push("the config has a top-level 'plots' key; the " +
                          "config should be the plots object itself -- " +
                          "remove the { \"plots\": ... } wrapper");
        }

        // Datasets
        if (!isObject(config.datasets)) {
            problems.push("'datasets' must be an object of named datasets, " +
                          'e.g. { "speakers": { "path": "speakers.csv" } }');
        } else {
            for (const [name, dataset] of Object.entries(config.datasets)) {
                checkDataset(name, dataset, problems);
            }
        }

        // Global embedding options
        if (config.globalConfig !== undefined &&
            !isObject(config.globalConfig)) {
            problems.push("'globalConfig' must be an object of Vega Embed " +
                          'options for all plots, e.g. { "actions": false }');
        }

        // Plots
        if (!Array.isArray(config.plotList)) {
            problems.push("'plotList' must be an array of plots");
        } else {
            // (Invalid datasets were reported above; check the plots
            // against none)
            let datasets = {};
            if (isObject(config.datasets)) {
                datasets = config.datasets;
            }
            const seenIds = new Set();
            for (const [index, plot] of config.plotList.entries()) {
                checkPlot(plot, index, datasets, seenIds, problems);
            }
        }
    }

    if (problems.length > 0) {
        const error = new Error("Invalid plots config:\n" +
                                problems.map((p) => `  - ${p}`).join("\n"));
        error.problems = problems;
        throw error;
    }

    // Normalise a copy: fill in the defaults
    const normalisedConfig = structuredClone(config);
    if (normalisedConfig.globalConfig === undefined) {
        normalisedConfig.globalConfig = {};
    }
    for (const plot of normalisedConfig.plotList) {
        if (plot.plotCardSpan === undefined) {
            plot.plotCardSpan = 1;
        }
    }

    return(normalisedConfig);
}
