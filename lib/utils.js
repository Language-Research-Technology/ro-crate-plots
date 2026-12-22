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
