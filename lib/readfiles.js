/**
 * @fileoverview Reading `path` datasets from disk (Node only).
 *
 * `readDatasetFiles` reads the CSV and JSON files named by the `path`
 * datasets of a plots config, and returns their data keyed by dataset name,
 * ready to be passed on as the data of those datasets. Callers outside Node
 * (e.g. in the browser) read files their own way.
 *
 * Files are read with arquero's `loadCSV` and `loadJSON`, keeping values as
 * they are written (`autoType: false`): CSV values stay strings (empty cells
 * are null) and Vega parses them itself; JSON values keep their JSON types.
 *
 * @author Anton Malko
 * @author Claude Opus 5.5 (Anthropic)
 */

import fs from "node:fs/promises";
import path from "node:path";
import * as aq from "arquero";
import { getReferencedDatasets } from "./prepareplots.js";
import { validatePlotsConfig } from "./validateconfig.js";

// =============================================================================
//  READING FILES
// =============================================================================

/**
 * Check the column names in the header row of a CSV file
 *
 * arquero keeps columns with the same name in the table, but when the table
 * is turned into row objects only the last of them survives, silently.
 * Columns with no name are almost always a mistake in the file.
 *
 * @param {string[]} header - Column names, as read by arquero
 * @throws {Error} If some names are empty or duplicated
 */
function checkCSVHeader(header) {
    const unnamed = header.flatMap((name, i) => name.trim() === "" ? [i + 1] : []);
    if (unnamed.length > 0) {
        throw new Error(`column(s) ${unnamed.join(", ")} have no name in the ` +
                        "header row");
    }

    const seen = new Set();
    const duplicates = new Set();
    for (const name of header) {
        (seen.has(name) ? duplicates : seen).add(name);
    }
    if (duplicates.size > 0) {
        throw new Error("duplicate column name(s) in the header row: " +
                        [...duplicates].map((name) => `"${name}"`).join(", "));
    }
}

/**
 * Read a CSV file
 *
 * @param {string} file - Path to the file
 * @returns {Promise<Array.<Object>>} The data, as an Array of row objects
 * @throws {Error} If the file can't be read or is empty, or the header has
 *   empty or duplicate column names
 */
async function readCSV(file) {
    // arquero fails with an obscure error on an empty file.
    if ((await fs.stat(file)).size === 0) throw new Error("the file is empty");

    const table = await aq.loadCSV(file, { autoType: false });
    checkCSVHeader(table.columnNames());   // before objects() can drop columns
    return(table.objects());
}

/**
 * Read a JSON file
 *
 * The JSON can be an Array of row objects, or an object of columns
 * (`{ "<column>": [values] }`), as arquero accepts. arquero doesn't check the
 * format further: array items that are not objects give empty rows or none.
 * Duplicate keys in an object are lost when the JSON is parsed (the last one
 * wins); unlike duplicate CSV column names, this isn't checked.
 *
 * @param {string} file - Path to the file
 * @returns {Promise<Array.<Object>>} The data, as an Array of row objects
 * @throws {Error} If the file can't be read or parsed
 */
async function readJSON(file) {
    const table = await aq.loadJSON(file, { autoType: false });
    return(table.objects());
}

/**
 * Read one dataset file, as CSV or JSON depending on its extension
 *
 * @param {string} filePath - Path as written in the config
 * @param {string} baseDir - Directory relative paths are resolved against
 * @returns {Promise<Array.<Object>>} The data, as an Array of row objects
 * @throws {Error} If the file can't be read
 */
async function readDataFile(filePath, baseDir) {
    const file = path.resolve(baseDir, filePath);
    try {
        return(/\.csv$/i.test(filePath) ? await readCSV(file) : await readJSON(file));
    } catch (error) {
        if (error.code === "ENOENT") {
            throw new Error(`file "${filePath}" was not found`);
        }
        throw new Error(`can't read "${filePath}": ${error.message}`);
    }
}

// =============================================================================
//  READING DATASET FILES
// =============================================================================

/**
 * Read the files of the `path` datasets referenced by the plots in a plots
 * config
 *
 * Only `path` datasets referenced by at least one plot are read. Data from
 * CSV files has string values (empty cells are null); data from JSON files
 * keeps its JSON types.
 *
 * The config is validated first, as callers usually read the files before
 * passing the config on to `preparePlots`.
 *
 * @param {Object} config - Plots config
 * @param {string} baseDir - Directory relative paths are resolved against,
 *   usually the directory of the config file
 * @returns {Promise<{data: Object<string, Array.<Object>>,
 *   problems: Array.<{name: string, message: string}>}>} Data keyed by
 *   dataset name, and a problem for each file that couldn't be read or
 *   parsed (such datasets are absent from `data`).
 * @throws {Error} If the config is invalid (see `validatePlotsConfig`)
 */
export async function readDatasetFiles(config, baseDir) {
    validatePlotsConfig(config);

    const data = {};
    const problems = [];

    for (const name of getReferencedDatasets(config)) {
        const filePath = config.datasets[name]?.path;
        if (filePath === undefined) continue;   // not a path dataset

        try {
            data[name] = await readDataFile(filePath, baseDir);
        } catch (error) {
            problems.push({ name, message: error.message });
        }
    }

    return({ data, problems });
}
