/**
 * @fileoverview Building the Vega / Vega-Lite spec of each plot in a plots
 * config, with the plot's data embedded in it.
 *
 * Each spec is self-contained: it carries its own data, cut down to the
 * columns the plot uses, so it can be rendered, shipped or pasted into the
 * Vega editor on its own.
 *
 * A config defines each plot in one of two ways:
 *
 * + `specRecipe` -- the plot described at a higher level than a spec: a
 *   plot function from `plots.js` and its arguments; the function makes the
 *   spec.
 *   The columns kept are those named by the field arguments (`xVar`, `yVar`,
 *   `colorVar`).
 * + `customSpec` -- a whole Vega or Vega-Lite spec, written in the config and
 *   used as written. The columns kept are those the spec mentions (see
 *   `mentionedColumns`).
 *
 * Each plot is built in two stages: first its spec without data, from the
 * config alone; then a copy with the dataset's data embedded. Users can ask
 * for the specs to be saved to files, to see what was generated and build
 * their own `customSpec` on it. These files hold the spec without data (see
 * `specFileList`), to avoid leaking data by accident; a `customSpec` can't
 * hold data of its own anyway.
 *
 * If a plot refers to a field that isn't in its dataset, the plot gets a
 * warning. If a plot can't be built at all, it gets an `error` instead, and
 * the other plots are built as usual.
 *
 * @author Anton Malko
 * @author Claude Opus 5.5 (Anthropic)
 */

import {
    barPlotCount, barPlotPercent, boxPlot, histogramPlot, scatterPlot
} from "./plots.js";
import { hasCustomSpec, plotLabel } from "./validateconfig.js";
import { isObject, isVegaSpec, vegaDataEntry } from "./utils.js";

// Plot functions a `specRecipe` can name, by name
const PLOT_FUNCTIONS = {
    barPlotCount, barPlotPercent, boxPlot, histogramPlot, scatterPlot
};

// Plot functions that exist but aren't supported in the core yet
const MAP_PLOT_FUNCTIONS = ["plotMapHeatmap"];

// Plot function arguments that name columns of the dataset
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
 * @param {string[]} columns - Columns to keep
 * @returns {Array.<Object>} New rows; the data itself is not changed
 */
function selectColumns(data, columns) {
    return(data.map((row) => {
        const selected = {};
        for (const column of columns) {
            if (Object.hasOwn(row, column)) {
                selected[column] = row[column];
            }
        }
        return(selected);
    }));
}

function unknownFieldWarning(field, datasetName) {
    return(`field "${field}" is not in dataset "${datasetName}"`);
}

// =============================================================================
//  EMBEDDING DATA
// =============================================================================

/**
 * Embed a dataset's data in a copy of a plot's spec: the second stage of
 * building a plot, for both `specRecipe` and `customSpec` plots
 *
 * Where the data goes:
 *
 * + Vega-Lite: `data.values`, keeping whatever else is in `data`
 *   (e.g. `{ name, format, values }`).
 * + Vega: `values` of the `data` entry whose `name` is the dataset's name
 *   (e.g. `data: [{ name: "speakers", values }, ...]`).
 *
 * The spec must have that place for the data (see `hasPlaceForData`). The
 * place is always empty, as config validation rejects custom specs with data
 * of their own.
 *
 * @param {Object} spec - Vega or Vega-Lite spec without data
 * @param {string} datasetName - Name of the plot's dataset
 * @param {Array.<Object>} values - The data to embed
 * @returns {Object} A copy of the spec, with the data
 */
function embedData(spec, datasetName, values) {
    const specWithData = structuredClone(spec);

    // Vega: fill the `data` entry named after the dataset
    if (isVegaSpec(specWithData)) {
        const target = vegaDataEntry(specWithData, datasetName);
        target.values = values;
        return(specWithData);
    }

    // Vega-Lite: add the values to `data`
    specWithData.data = { ...specWithData.data, values };
    return(specWithData);
}

/**
 * Whether a spec has a place to put a dataset's data (see `embedData`)
 *
 * A Vega-Lite spec always has a place for data: its `data` object, which
 * `embedData` adds if the spec has none. In a Vega spec, `data` is a list of
 * entries, each with its own `name`; the spec has a place for data only if one
 * of these entries has the same name as the dataset. Plot functions always
 * make Vega-Lite specs, so only a Vega custom spec can lack a place for
 * data.
 *
 * @param {Object} spec - Vega or Vega-Lite spec
 * @param {string} datasetName - Name of the plot's dataset
 * @returns {boolean} True if the data can be embedded
 */
function hasPlaceForData(spec, datasetName) {
    if (!isVegaSpec(spec)) {
        return(true);
    }
    return(vegaDataEntry(spec, datasetName) !== undefined);
}

// =============================================================================
//  PLOTS FROM A SPEC RECIPE (`specRecipe`)
// =============================================================================

// The config names a plot function from `plots.js` and its arguments; the
// function makes the spec

/**
 * The spec of a `specRecipe` plot, without data: the recipe's plot function
 * is called with just the dataset's name, so the spec refers to the dataset
 * by name and contains none of its data. Plot functions never look at the
 * data, so this needs only the config.
 *
 * @param {Object} plot - Plot entry
 * @returns {Object} Vega-Lite spec
 * @throws {Error} If the plot can't be built
 */
function specFromRecipe(plot) {
    const { plotFunction, args } = plot.specRecipe;

    // Find the plot function
    if (MAP_PLOT_FUNCTIONS.includes(plotFunction)) {
        throw new Error("map plots are not supported yet");
    }
    if (!Object.hasOwn(PLOT_FUNCTIONS, plotFunction)) {
        throw new Error(`unknown plot function "${plotFunction}" (available: ` +
                        `${Object.keys(PLOT_FUNCTIONS).join(", ")})`);
    }

    // Given a dataset name for its data, a plot function names it in the spec
    return(PLOT_FUNCTIONS[plotFunction]({
        ...structuredClone(args),
        data: plot.dataset.name
    }));
}

/**
 * The columns a `specRecipe` plot uses: those named by its field arguments
 * (`xVar`, `yVar`, `colorVar`). Warns about any the dataset doesn't have.
 *
 * @param {Object} plot - Plot entry
 * @param {Array.<Object>} data - The plot's dataset's data
 * @param {string[]} warnings - List to add warnings to
 * @returns {string[]} Column names
 */
function recipeColumns(plot, data, warnings) {
    // The columns named by the field arguments, each once
    const args = plot.specRecipe.args;
    const fields = new Set();
    for (const arg of FIELD_ARGS) {
        if (args[arg] !== undefined) {
            fields.add(args[arg]);
        }
    }

    // Warn about any the dataset doesn't have
    const columns = datasetColumns(data);
    for (const field of fields) {
        if (!columns.includes(field)) {
            warnings.push(unknownFieldWarning(field, plot.dataset.name));
        }
    }

    return([...fields]);
}

// =============================================================================
//  PLOTS WITH A SPEC WRITTEN IN THE CONFIG (`customSpec`)
// =============================================================================

// The config holds a whole Vega or Vega-Lite spec, used as written; only the
// dataset's data is added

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
 * @param {function(string, *)} callback - Called with the key and value of
 *   each property found, e.g. `("field", "language")` for
 *   `{ "field": "language" }`
 */
function forEachProperty(value, callback) {
    if (Array.isArray(value)) {
        value.forEach((item) => forEachProperty(item, callback));
    } else if (isObject(value)) {
        for (const [key, item] of Object.entries(value)) {
            callback(key, item);
            forEachProperty(item, callback);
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
 * Whether a string from a spec mentions a column: is its name (as is, or with
 * Vega-Lite escapes, e.g. `speaker\.name`), or refers to it in an expression
 * (`datum.year`, `datum['year']` or `datum["year"]`)
 *
 * @param {string} string - A string from the spec
 * @param {string} column - Column name
 * @returns {boolean} True if the string mentions the column
 */
function mentionsColumn(string, column) {
    // The column's name, as is or escaped
    if (string === column || removeFieldEscapes(string) === column) {
        return(true);
    }

    // `datum.year` in an expression (but not `datum.years`)
    const dotted = new RegExp(`\\bdatum\\.${escapeRegExp(column)}(?![\\w$])`);
    if (dotted.test(string)) {
        return(true);
    }

    // `datum['year']` or `datum["year"]` in an expression
    return(string.includes(`datum['${column}']`) ||
           string.includes(`datum["${column}"]`));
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
            if (typeof item === "string") {
                strings.push(item);
            }
        }
    });

    // Keep a column if any string in the spec mentions it
    return(columns.filter((column) =>
        strings.some((string) => mentionsColumn(string, column))));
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
 * Vega specs can't be checked this way. A Vega spec can have several data
 * sources (derived data, lookup tables), and a `field` refers to whichever
 * one is in use at that point; transforms create fields under default names
 * that never appear in the spec (e.g. `count`, `bin0`, `y0`); and a field
 * can be a signal. Telling a typo from a correct field would mean following
 * the spec's dataflow, as Vega itself does, and a simpler check would warn
 * about correct specs.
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
            // One name, or a list of names
            for (const name of [value].flat()) {
                if (typeof name === "string") {
                    created.add(name);
                }
            }
        } else if (key === "fold") {
            created.add("key");
            created.add("value");
        }
    });

    for (const field of fields) {
        const name = removeFieldEscapes(field);
        const isEscaped = name !== field;

        // A column name with an unescaped dot or bracket: read as nested
        if (!isEscaped && /[.[\]]/.test(field) && columns.includes(field)) {
            const escaped = field.replace(/[.[\]]/g, "\\\\$&");
            warnings.push(`field "${field}" refers to a nested value; ` +
                          `to use the column "${field}", write it as ` +
                          `"${escaped}"`);

        // Neither a column nor created in the spec
        } else if (!columns.includes(name) && !created.has(name)) {
            warnings.push(unknownFieldWarning(name, datasetName));
        }
    }
}

/**
 * The columns a `customSpec` plot uses: those its spec mentions (see
 * `mentionedColumns`). For a Vega-Lite spec, also warns about fields the
 * dataset doesn't have; Vega specs can't be checked reliably (see
 * `checkFields`).
 *
 * @param {Object} plot - Plot entry
 * @param {Array.<Object>} data - The plot's dataset's data
 * @param {string[]} warnings - List to add warnings to
 * @returns {string[]} Column names
 */
function customSpecColumns(plot, data, warnings) {
    const spec = plot.customSpec;
    const columns = datasetColumns(data);

    if (!isVegaSpec(spec)) {
        checkFields(spec, columns, plot.dataset.name, warnings);
    }
    return(mentionedColumns(spec, columns));
}

// =============================================================================
//  BUILDING THE SPECS OF ALL PLOTS
// =============================================================================

/**
 * Build the spec of each plot in a plots config, with its data embedded
 *
 * Internal: called only by `preparePlots`, after it has validated the config
 * with `validatePlotsConfig`, so the config is assumed valid here. Neither
 * the config nor the datasets' data are changed.
 *
 * @param {Object} config - Validated plots config
 * @param {Object} collected - The result of `collectDatasets`
 * @param {Object<string, Array.<Object>>} collected.datasets - Data keyed by
 *   dataset name
 * @param {Array.<{name: string, message: string}>} collected.problems -
 *   Datasets that couldn't be collected
 * @returns {Array.<Object>} One result per plot, in `plotList` order:
 *   + `label` (string): how messages name the plot (see `plotLabel`)
 *   + `id`, `title` (string or undefined): as in the config
 *   + `span` (number): the plot's `plotCardSpan`
 *   + `datasetName` (string): the name of the plot's dataset
 *   + `specWithoutData` (Object or null): the spec before the dataset's data
 *     is embedded; null if it can't be made from the config (e.g. an unknown
 *     `plotFunction`)
 *   + `spec` (Object or null): the spec with the data; null if the plot has
 *     an `error`, which happens when `specWithoutData` is null or when the
 *     plot's dataset has no data
 *   + `embedOptions` (Object): `globalConfig` merged with the plot's `config`
 *   + `warnings` (string[]): problems that didn't stop the plot
 *   + `error` (string or null): why the plot couldn't be built, if it couldn't
 */
export function buildSpecs(config, { datasets, problems }) {
    return(config.plotList.map((plot, index) => {
        // Everything known from the config, whether or not the spec builds
        const result = {
            label: plotLabel(plot, index),
            id: plot.id,
            title: plot.title,
            span: plot.plotCardSpan,
            datasetName: plot.dataset.name,
            specWithoutData: null,
            spec: null,
            embedOptions: { ...config.globalConfig, ...plot.config },
            warnings: [],
            error: null
        };

        // The spec without data, from the config alone; anything that goes
        // wrong becomes this plot's error
        try {
            if (hasCustomSpec(plot)) {
                result.specWithoutData = structuredClone(plot.customSpec);
            } else {
                result.specWithoutData = specFromRecipe(plot);
            }
        } catch (error) {
            result.error = error.message;
            return(result);
        }

        // A plot without data can't be drawn: report its dataset's problem
        const name = plot.dataset.name;
        if (!Object.hasOwn(datasets, name)) {
            const problem = problems.find((p) => p.name === name);
            if (problem !== undefined) {
                result.error = `dataset "${name}": ${problem.message}`;
            } else {
                result.error = `dataset "${name}": no data is available`;
            }
            return(result);
        }

        // The columns the plot uses, with warnings about unknown fields
        const data = datasets[name];
        let columns;
        if (hasCustomSpec(plot)) {
            columns = customSpecColumns(plot, data, result.warnings);
        } else {
            columns = recipeColumns(plot, data, result.warnings);
        }

        // Embed the data, cut to those columns, if the spec has a place for it
        if (hasPlaceForData(result.specWithoutData, name)) {
            const values = selectColumns(data, columns);
            result.spec = embedData(result.specWithoutData, name, values);
        } else {
            result.warnings.push(`the spec has no data entry named ` +
                                 `"${name}", so no data was embedded`);
            result.spec = structuredClone(result.specWithoutData);
        }

        return(result);
    }));
}

// =============================================================================
//  SPEC FILES
// =============================================================================

/**
 * The list of spec files for built or prepared plots: each file's name and
 * contents, for users to see what was generated and build their own
 * `customSpec` on it. This only describes the files; the caller writes them.
 *
 * One file per plot that could be built: `<id>.json`, or `plot-<n>.json` (by
 * position, from 1) for a plot without an id. Each file holds the plot's
 * spec without data (`specWithoutData`), so files never carry the dataset's
 * data: the spec names the dataset, which is the form a `customSpec` takes.
 * A `customSpec` is written as it is in the config.
 *
 * @param {Array.<Object>} plots - All plots, in `plotList` order, from
 *   `preparePlots` or `buildSpecs`
 * @returns {Array.<{name: string, spec: Object}>} File names and specs
 * @throws {Error} If two plots get the same file name (an id like "plot-2"
 *   on a plot other than the second)
 */
export function specFileList(plots) {
    const files = [];
    const names = new Set();

    for (const [index, plot] of plots.entries()) {
        if (plot.specWithoutData === null) {
            continue;
        }

        // Name the file by the plot's id, or by its position
        let name = `plot-${index + 1}.json`;
        if (plot.id !== undefined) {
            name = `${plot.id}.json`;
        }
        if (names.has(name)) {
            throw new Error("two plots would be written to the same file, " +
                            `"${name}": give them different ids`);
        }
        names.add(name);

        files.push({ name, spec: plot.specWithoutData });
    }

    return(files);
}
