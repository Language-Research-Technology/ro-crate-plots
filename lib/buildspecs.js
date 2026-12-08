/**
 * @fileoverview Building the Vega / Vega-Lite spec of each plot in a plots
 * config, with the plot's data embedded in it.
 *
 * Each spec is self-contained: it carries its own data, cut down to the
 * columns the plot uses, so it can be rendered, shipped or pasted into the
 * Vega editor on its own.
 *
 * + `makeSpec` plots are built by a builder from `plots.js`; the columns kept
 *   are those named by the field arguments (`xVar`, `yVar`, `colorVar`).
 * + `customSpec` plots are used as written; the columns kept are those the
 *   spec mentions (see `mentionedColumns`).
 *
 * Fields a plot refers to that its dataset doesn't have give a warning on the
 * plot. One plot's failure never stops the others: it becomes that plot's
 * `error`.
 *
 * @author Anton Malko
 * @author Claude Opus 5.5 (Anthropic)
 */

import {
    barPlotCount, barPlotPercent, boxPlot, histogramPlot, scatterPlot
} from "./plots.js";
import { hasCustomSpec, plotLabel } from "./validateconfig.js";
import { isObject, isVegaSpec } from "./utils.js";

// Builders available to `makeSpec`, by name
const BUILDERS = { barPlotCount, barPlotPercent, boxPlot, histogramPlot, scatterPlot };

// Builders that exist but aren't supported in the core yet
const MAP_BUILDERS = ["plotMapHeatmap"];

// Builder arguments that name columns of the dataset
const FIELD_ARGS = ["xVar", "yVar", "colorVar"];

// =============================================================================
//  HELPER FUNCTIONS
// =============================================================================

/**
 * Names of the columns of a dataset: the keys found across all its rows
 *
 * @param {Array.<Object>} data - The dataset's data
 * @returns {string[]} Column names, in the order first found
 */
function datasetColumns(data) {
    const columns = new Set();
    for (const row of data) {
        for (const key of Object.keys(row)) {
            columns.add(key);
        }
    }
    return([...columns]);
}

/**
 * A copy of a dataset's data with only some of its columns
 *
 * @param {Array.<Object>} data - The dataset's data
 * @param {Iterable.<string>} columns - Columns to keep (an Array or a Set)
 * @returns {Array.<Object>} New rows; the data itself is not changed
 */
function selectColumns(data, columns) {
    return(data.map((row) => {
        const selected = {};
        for (const column of columns) {
            if (Object.hasOwn(row, column)) selected[column] = row[column];
        }
        return(selected);
    }));
}

function unknownFieldWarning(field, datasetName) {
    return(`field "${field}" is not in dataset "${datasetName}"`);
}

// =============================================================================
//  makeSpec PLOTS
// =============================================================================

/**
 * Build the spec of a `makeSpec` plot, with its data embedded
 *
 * @param {Object} plot - Plot entry
 * @param {Array.<Object>} data - The plot's dataset's data
 * @param {string[]} warnings - List to add warnings to
 * @returns {Object} Vega-Lite spec
 * @throws {Error} If the plot can't be built
 */
function buildMakeSpec(plot, data, warnings) {
    const { plotFunction, args } = plot.makeSpec;

    // Find the builder
    if (MAP_BUILDERS.includes(plotFunction)) {
        throw new Error("map plots are not supported yet");
    }
    if (!Object.hasOwn(BUILDERS, plotFunction)) {
        throw new Error(`unknown plot function "${plotFunction}" (available: ` +
                        `${Object.keys(BUILDERS).join(", ")})`);
    }

    // The columns the plot uses: those named by its field arguments. Warn
    // about any the dataset doesn't have.
    const fields = new Set();
    for (const arg of FIELD_ARGS) {
        if (args[arg] !== undefined) fields.add(args[arg]);
    }

    const columns = datasetColumns(data);
    for (const field of fields) {
        if (!columns.includes(field)) {
            warnings.push(unknownFieldWarning(field, plot.dataset.name));
        }
    }

    // Build the spec from just those columns. The builder puts the data into
    // the spec itself.
    return(BUILDERS[plotFunction]({
        ...structuredClone(args),
        data: selectColumns(data, fields)
    }));
}

// =============================================================================
//  customSpec PLOTS
// =============================================================================

/**
 * Go through every property of every object in a spec, at any depth, and
 * call a function on each
 *
 * This does the walking through nested objects and arrays, so the caller only
 * says what to do with a single property. For example, `checkFields` passes a
 * function that collects the value of every `field` property:
 *
 *     forEachProperty(spec, (key, value) => {
 *         if (key === "field") fields.add(value);
 *     });
 *
 * @param {*} value - Spec, or a part of it
 * @param {function(string, *)} fun - Called with the key and value of each
 *   property found, e.g. `("field", "language")` for
 *   `{ "field": "language" }`
 */
function forEachProperty(value, fun) {
    if (Array.isArray(value)) {
        value.forEach((item) => forEachProperty(item, fun));
    } else if (isObject(value)) {
        for (const [key, item] of Object.entries(value)) {
            fun(key, item);
            forEachProperty(item, fun);
        }
    }
}

/**
 * A field name as written in a Vega-Lite spec, with its escapes removed
 *
 * In a Vega-Lite `field`, a dot or square brackets mean "go into a nested
 * object": `"speaker.name"` is the `name` inside `speaker`. To refer to a
 * column whose name contains them, the spec escapes them with a backslash,
 * written `"speaker\\.name"` in JSON. Removing the backslashes gives the
 * column name, `speaker.name`, to compare with the dataset's columns.
 *
 * @param {string} field - Field name as written in the spec
 * @returns {string} The name without escapes
 */
function removeFieldEscapes(field) {
    return(field.replace(/\\(.)/g, "$1"));
}

function escapeRegExp(text) {
    return(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
}

/**
 * The columns of a dataset that a spec mentions
 *
 * A column counts as mentioned if some string in the spec equals its name
 * (as in `field`, `fold`, `repeat` or `groupby`), or refers to it in an
 * expression (`datum.year`, `datum['year']` or `datum["year"]`). This keeps
 * every column the spec could use; a string that happens to equal a column
 * name, e.g. in a title, only keeps one column too many.
 *
 * @param {Object} spec - Vega or Vega-Lite spec
 * @param {string[]} columns - The dataset's columns
 * @returns {string[]} The columns mentioned
 */
function mentionedColumns(spec, columns) {
    // All strings in the spec: property values, and the items of lists such
    // as `fold: ["a", "b"]`
    const strings = [];
    forEachProperty(spec, (key, value) => {
        for (const item of [value].flat()) {
            if (typeof item === "string") strings.push(item);
        }
    });

    // Keep a column if any string in the spec is its name, or an expression
    // referring to it.
    return(columns.filter((column) => {
        const dotted = new RegExp(`\\bdatum\\.${escapeRegExp(column)}(?![\\w$])`);
        const bracketed = [`datum['${column}']`, `datum["${column}"]`];

        return(strings.some((string) =>
            string === column ||
            removeFieldEscapes(string) === column ||
            dotted.test(string) ||
            bracketed.some((reference) => string.includes(reference))));
    }));
}

/**
 * Warn about fields a Vega-Lite spec refers to that are neither columns of
 * the dataset nor created in the spec (by an `as`, or by `fold`, which
 * creates `key` and `value` by default)
 *
 * Also warn about a field that names a column containing a dot or brackets
 * without escaping them: Vega-Lite would read it as a nested value and find
 * nothing, as plot data is always flat.
 *
 * @param {Object} spec - Vega-Lite spec
 * @param {string[]} columns - The dataset's columns
 * @param {string} datasetName - Dataset name, for the message
 * @param {string[]} warnings - List to add warnings to
 */
function checkFields(spec, columns, datasetName, warnings) {
    // Collect the fields the spec refers to, and the names it creates itself
    const fields = new Set();
    const created = new Set();

    forEachProperty(spec, (key, value) => {
        if (key === "field" && typeof value === "string") {
            fields.add(value);
        } else if (key === "as") {
            [value].flat().filter((name) => typeof name === "string")
                   .forEach((name) => created.add(name));
        } else if (key === "fold") {
            created.add("key");
            created.add("value");
        }
    });

    for (const field of fields) {
        const name = removeFieldEscapes(field);

        // A column name with an unescaped dot or bracket: read as nested
        if (name === field && /[.[\]]/.test(field) && columns.includes(field)) {
            const escaped = field.replace(/[.[\]]/g, "\\\\$&");
            warnings.push(`field "${field}" refers to a nested value; to use the ` +
                          `column "${field}", write it as "${escaped}"`);

        // Neither a column nor created in the spec
        } else if (!columns.includes(name) && !created.has(name)) {
            warnings.push(unknownFieldWarning(name, datasetName));
        }
    }
}

function ownDataWarning(datasetName) {
    return(`the spec has its own data, so dataset "${datasetName}" is not used`);
}

/**
 * Build the spec of a `customSpec` plot: a copy of the spec with its data
 * embedded
 *
 * A Vega spec (by its `$schema`, see `isVegaSpec`) gets the data as the `values` of its
 * `data` entry named after the dataset. A Vega-Lite spec gets it as
 * `data.values`. A spec that already has its own values there is left as it
 * is, with a warning that the plot's dataset is not used.
 *
 * @param {Object} plot - Plot entry
 * @param {Array.<Object>} data - The plot's dataset's data
 * @param {string[]} warnings - List to add warnings to
 * @returns {Object} Vega or Vega-Lite spec
 */
function buildCustomSpec(plot, data, warnings) {
    const spec = structuredClone(plot.customSpec);
    const datasetName = plot.dataset.name;
    const columns = datasetColumns(data);

    // Before embedding: the data's own strings mustn't count as mentions.
    const values = selectColumns(data, mentionedColumns(spec, columns));

    // Vega: put the data into the matching entry of the `data` list
    if (isVegaSpec(spec)) {
        let target;
        if (Array.isArray(spec.data)) {
            target = spec.data.find((entry) => entry.name === datasetName);
        }
        if (!target) {
            warnings.push(`the spec has no data entry named "${datasetName}", ` +
                          "so no data was embedded");
        } else if (target.values !== undefined) {
            warnings.push(ownDataWarning(datasetName));
        } else {
            // Values win over a url anyway; removing it keeps the spec valid
            // and free of a link to a remote file
            target.values = values;
            delete target.url;
        }
        return(spec);
    }

    // Vega-Lite: leave a spec with its own data alone; otherwise check its
    // fields and embed the values (keeping `name` and `format`; a `url` is
    // removed, as for Vega)
    if (spec.data?.values !== undefined) {
        warnings.push(ownDataWarning(datasetName));
        return(spec);
    }

    checkFields(spec, columns, datasetName, warnings);
    spec.data = { ...spec.data, values };
    delete spec.data.url;
    return(spec);
}

// =============================================================================
//  BUILDING SPECS
// =============================================================================

/**
 * Build the spec of each plot in a plots config, with its data embedded
 *
 * The config must already have been validated with `validatePlotsConfig`.
 * Neither the config nor the datasets' data are changed.
 *
 * @param {Object} config - Validated plots config
 * @param {Object} collected - The result of `collectDatasets`
 * @param {Object<string, Array.<Object>>} collected.datasets - Data keyed by
 *   dataset name
 * @param {Array.<{name: string, message: string}>} collected.problems -
 *   Datasets that couldn't be collected
 * @returns {Array.<{label: string, id: (string|undefined),
 *   title: (string|undefined), span: number, spec: (Object|null),
 *   embedOptions: Object, warnings: string[], error: (string|null)}>} One
 *   result per plot, in `plotList` order. `spec` is null when `error` is set.
 */
export function buildSpecs(config, { datasets, problems }) {
    return(config.plotList.map((plot, index) => {
        // Everything known from the config, whether or not the spec builds
        const result = {
            label: plotLabel(plot, index),
            id: plot.id,
            title: plot.title,
            span: plot.plotCardSpan,
            spec: null,
            embedOptions: { ...config.globalConfig, ...plot.config },
            warnings: [],
            error: null
        };

        // A plot without data can't be built: report its dataset's problem
        const name = plot.dataset.name;
        if (!Object.hasOwn(datasets, name)) {
            const problem = problems.find((p) => p.name === name);
            result.error = `dataset "${name}": ` +
                           (problem?.message ?? "no data is available");
            return(result);
        }

        // Build the spec; anything that goes wrong becomes this plot's error
        try {
            result.spec = hasCustomSpec(plot)
                ? buildCustomSpec(plot, datasets[name], result.warnings)
                : buildMakeSpec(plot, datasets[name], result.warnings);
        } catch (error) {
            result.error = error.message;
        }

        return(result);
    }));
}
