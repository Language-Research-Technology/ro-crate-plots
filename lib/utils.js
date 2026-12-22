/**
 * Small helpers shared by several modules.
 */

/**
 * Tell whether a value is a plain object: not null, not an Array
 *
 * @param {*} value - Value to check
 * @returns {boolean}
 */
export function isObject(value) {
    return(value !== null && typeof value === "object" && !Array.isArray(value));
}

/**
 * Tell whether a spec is Vega (rather than Vega-Lite), by its $schema
 *
 * Follows vega-embed, which draws the interactive view: a spec without a
 * $schema is taken as Vega-Lite. Using the same rule everywhere means data
 * embedding, the static SVG and the interactive view never disagree about
 * what a spec is.
 *
 * @param {Object} spec - Vega or Vega-Lite spec
 * @returns {boolean} true for a Vega spec
 */
export function isVegaSpec(spec) {
    if (typeof spec.$schema !== "string") {
        return(false);
    }
    return(/\/schema\/vega\/v\d/.test(spec.$schema));
}

/**
 * The entry of a Vega spec's `data` list whose `name` is a dataset's name:
 * where that dataset's data goes in a Vega spec
 *
 * Used both when embedding the data and when checking that a `customSpec`
 * has no data of its own there, so the two always agree on the place.
 *
 * @param {Object} spec - Vega spec
 * @param {string} datasetName - Name of the plot's dataset
 * @returns {(Object|undefined)} The entry, or undefined if there is none
 */
export function vegaDataEntry(spec, datasetName) {
    if (!Array.isArray(spec.data)) {
        return(undefined);
    }
    return(spec.data.find(
        (entry) => isObject(entry) && entry.name === datasetName
    ));
}

// The groups of a config's `datasets`, named after where the data is: in
// the calling program's memory, in files, or written in the config
export const DATASET_GROUPS = ["memory", "files", "values"];

/**
 * Find a dataset in a config's `datasets`, whichever group it is in
 *
 * @param {Object} config - Plots config with a valid `datasets`
 * @param {string} name - Dataset name
 * @returns {({group: string, source: *}|undefined)} The dataset's group
 *   ("memory", "files" or "values") and what the group gives for it (the
 *   name it is passed in under, the file path, or the rows); undefined if
 *   no group has the dataset
 */
export function findDataset(config, name) {
    for (const group of DATASET_GROUPS) {
        const entries = config.datasets[group];
        if (isObject(entries) && Object.hasOwn(entries, name)) {
            return({ group, source: entries[name] });
        }
    }
    return(undefined);
}
