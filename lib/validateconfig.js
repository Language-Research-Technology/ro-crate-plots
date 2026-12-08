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
 *   "plotList": [ { "id", "dataset": { "name" }, "makeSpec" | "customSpec",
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

const DATASET_TYPES = ["table", "path", "values"];
const PLOT_CARD_SPANS = [1, 2, 3];

// =============================================================================
//  HELPER FUNCTIONS
// =============================================================================

function isObject(value) {
    return(value !== null && typeof value === "object" && !Array.isArray(value));
}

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
    const id = isObject(plot) && isNonEmptyString(plot.id) ? ` ("${plot.id}")` : "";
    return(`Plot ${index + 1}${id}`);
}

/**
 * Whether a plot has a `customSpec` to use
 *
 * A non-empty `customSpec` takes precedence over `makeSpec`; an empty one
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
        problems.push(`${where} must be an object`);
        return;
    }

    const datasetTypes = DATASET_TYPES.filter((type) => Object.hasOwn(dataset, type));

    if (datasetTypes.length !== 1) {
        problems.push(`${where} must have exactly one of 'table', 'path' or ` +
                      `'values' (found ${datasetTypes.length ? datasetTypes.join(", ") : "none"})`);
        return;
    }

    if (datasetTypes[0] === "table" && !isNonEmptyString(dataset.table)) {
        problems.push(`${where}.table must be a non-empty string`);
    }

    if (datasetTypes[0] === "path" &&
        !(typeof dataset.path === "string" && /\.(csv|json)$/i.test(dataset.path))) {
        problems.push(`${where}.path must be a path to a .csv or .json file`);
    }

    if (datasetTypes[0] === "values" && !Array.isArray(dataset.values)) {
        problems.push(`${where}.values must be an array of rows`);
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
        problems.push(`${where} must be an object`);
        return;
    }

    // Optional id: if given, it must be a non-empty string, unique in the list
    if (isNonEmptyString(plot.id)) {
        if (seenIds.has(plot.id)) {
            problems.push(`${where}: duplicate id`);
        }
        seenIds.add(plot.id);
    } else if (plot.id !== undefined) {
        problems.push(`${where}: 'id', if given, must be a non-empty string`);
    }

    // Dataset
    if (!isObject(plot.dataset) || !isNonEmptyString(plot.dataset.name)) {
        problems.push(`${where}: 'dataset.name' must be a non-empty string`);
    } else if (!Object.hasOwn(datasets, plot.dataset.name)) {
        problems.push(`${where}: dataset "${plot.dataset.name}" is not defined ` +
                      "in 'datasets'");
    }

    // Spec source: makeSpec and/or a non-empty customSpec
    if (plot.customSpec !== undefined && !isObject(plot.customSpec)) {
        problems.push(`${where}: 'customSpec' must be an object`);
    }

    if (plot.makeSpec !== undefined) {
        if (!isObject(plot.makeSpec)) {
            problems.push(`${where}: 'makeSpec' must be an object`);
        } else {
            if (!isNonEmptyString(plot.makeSpec.plotFunction)) {
                problems.push(`${where}: 'makeSpec.plotFunction' must be a ` +
                              "non-empty string");
            }
            if (!isObject(plot.makeSpec.args)) {
                problems.push(`${where}: 'makeSpec.args' must be an object`);
            }
        }
    } else if (!hasCustomSpec(plot)) {
        problems.push(`${where}: needs either 'makeSpec' or a non-empty ` +
                      "'customSpec'");
    }

    if (Object.hasOwn(plot, "generatedSpec")) {
        problems.push(`${where}: 'generatedSpec' is no longer a config field; ` +
                      "remove it (generated specs can be written to a " +
                      "separate file instead)");
    }

    // Optional fields
    if (plot.config !== undefined && !isObject(plot.config)) {
        problems.push(`${where}: 'config' must be an object`);
    }

    if (plot.plotCardSpan !== undefined &&
        !PLOT_CARD_SPANS.includes(plot.plotCardSpan)) {
        problems.push(`${where}: 'plotCardSpan' must be 1, 2 or 3`);
    }

    if (plot.title !== undefined && typeof plot.title !== "string") {
        problems.push(`${where}: 'title' must be a string`);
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
        problems.push("the config must be an object");
    } else {
        if (Object.hasOwn(config, "plots")) {
            problems.push("the config has a top-level 'plots' key; the config " +
                          "should be the plots object itself -- remove the " +
                          "{ \"plots\": ... } wrapper");
        }

        // Datasets
        if (!isObject(config.datasets)) {
            problems.push("'datasets' must be an object of named datasets");
        } else {
            for (const [name, dataset] of Object.entries(config.datasets)) {
                checkDataset(name, dataset, problems);
            }
        }

        // Global embedding options
        if (config.globalConfig !== undefined && !isObject(config.globalConfig)) {
            problems.push("'globalConfig' must be an object");
        }

        // Plots
        if (!Array.isArray(config.plotList)) {
            problems.push("'plotList' must be an array");
        } else {
            const datasets = isObject(config.datasets) ? config.datasets : {};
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

    // Normalise a copy
    const normalised = structuredClone(config);
    normalised.globalConfig ??= {};
    for (const plot of normalised.plotList) {
        plot.plotCardSpan ??= 1;
    }

    return(normalised);
}
