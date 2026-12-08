/**
 * @fileoverview Collecting the data of the datasets named in a plots config.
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
 * A dataset whose data is missing or malformed is reported as a problem
 * rather than an error, so one bad dataset doesn't stop the plots that don't
 * use it.
 *
 * @author Anton Malko
 * @author Claude Opus 5.5 (Anthropic)
 */

// =============================================================================
//  HELPER FUNCTIONS
// =============================================================================

function isObject(value) {
    return(value !== null && typeof value === "object" && !Array.isArray(value));
}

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
        throw new Error(`${what} row ${badIndex + 1} is not an object (each ` +
                        "row must be an object mapping column names to values)");
    }
}

/**
 * Collect the data of one dataset
 *
 * @param {Object} config - Validated plots config
 * @param {string} name - Dataset name
 * @param {Object<string, Array.<Object>>} data - Data supplied by the caller,
 *   keyed by dataset name
 * @returns {Array.<Object>} The dataset's data
 * @throws {Error} If the data is missing or malformed
 */
function collectDataset(config, name, data) {
    const dataset = config.datasets[name];

    // values: the data is in the config
    if (Object.hasOwn(dataset, "values")) {
        checkFormat(dataset.values, "'values'");
        return(dataset.values);
    }

    // table or path: the data is supplied by the caller
    const source = Object.hasOwn(dataset, "table") ?
        `table "${dataset.table}"` : `file "${dataset.path}"`;

    if (!Object.hasOwn(data, name)) {
        throw new Error(`no data was supplied (${source})`);
    }

    checkFormat(data[name], `the data supplied (${source})`);
    return(data[name]);
}

// =============================================================================
//  COLLECTING DATASETS
// =============================================================================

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
 * Only datasets referenced by at least one plot are collected. The config
 * must already have been validated with `validatePlotsConfig`: this function
 * relies on it and doesn't check the config again.
 *
 * The data is not copied, so callers should not modify it.
 *
 * @param {Object} config - Validated plots config
 * @param {Object<string, Array.<Object>>} [data={}] - Data of the `table`
 *   and `path` datasets, keyed by dataset name
 * @returns {{datasets: Object<string, Array.<Object>>,
 *   problems: Array.<{name: string, message: string}>}} Data keyed by dataset
 *   name, and a problem for each dataset whose data is missing or malformed
 *   (such datasets are absent from `datasets`).
 */
export function collectDatasets(config, data = {}) {
    const datasets = {};
    const problems = [];

    for (const name of getReferencedDatasets(config)) {
        try {
            datasets[name] = collectDataset(config, name, data);
        } catch (error) {
            problems.push({ name, message: error.message });
        }
    }

    return({ datasets, problems });
}
