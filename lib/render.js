/**
 * @fileoverview The standalone dashboard: one HTML page with the plots of a
 * plots config, made from a Nunjucks template. Node only.
 *
 * It is a page-maker like ROCSS: the core (`preparePlots`, `plotHtml`,
 * `plotScripts`) makes the plots, and the template lays them out.
 *
 * @author Anton Malko
 * @author Claude Opus 5.5 (Anthropic)
 */

import fs from "node:fs/promises";
import path from "node:path";
import nunjucks from "nunjucks";
import { readDatasetFiles } from "./readfiles.js";
import { preparePlots } from "./prepareplots.js";
import { plotHtml, plotScripts } from "./plothtml.js";
import { specFileList } from "./buildspecs.js";

// The dashboard template that comes with the package
const DEFAULT_TEMPLATE = path.join(import.meta.dirname, "..", "template.html");

// Width in pixels per grid column. Narrower than the core's default (400),
// so that three columns with the template's padding and gaps fit a common
// laptop screen: about 1240 px in all.
const DASHBOARD_COLUMN_WIDTH = 360;

/**
 * Make a dashboard page from a plots config file
 *
 * The config file is only read, never written. Its `files` datasets are
 * read relative to the config file's directory; the rows of its `memory`
 * datasets are given by the caller.
 *
 * The template gets:
 * + `plots` -- the plots from `preparePlots`, each with `html` added (its
 *   `plotHtml`, or "" if it has an error);
 * + `scripts` -- `plotScripts`, to place once at the end of the body;
 * + `columnWidth` -- for the grid's CSS: a plot spanning n columns is drawn
 *   n × `columnWidth` wide.
 *
 * @param {Object} options
 * @param {string} options.configFile - Plots config file (JSON)
 * @param {string} [options.templateFile] - Nunjucks template; defaults to the
 *   package's `template.html`
 * @param {string} [options.outputHTML="dashboard.html"] - Page to write
 * @param {Object<string, Array.<Object>>} [options.memory={}] - Rows of
 *   `memory` datasets, under the names the config gives
 * @param {string} [options.dumpSpecs] - Folder to write each plot's spec to,
 *   without data (see `specFileList`); created if needed. Files of plots
 *   that no longer exist are not removed.
 * @param {string} [options.vega="inline"] - Where the page gets Vega from:
 *   "inline" or "cdn" (see `plotScripts`)
 * @param {number} [options.columnWidth=360] - Width in pixels per grid
 *   column (see `DASHBOARD_COLUMN_WIDTH`)
 * @returns {Promise<{plots: Array.<Object>,
 *   problems: Array.<{name: string, message: string}>}>} The plots and
 *   dataset problems from `preparePlots`, for the caller to report
 * @throws {Error} If the config file can't be read or the config is invalid
 */
export async function renderTemplate({
    configFile,
    templateFile = DEFAULT_TEMPLATE,
    outputHTML = "dashboard.html",
    memory = {},
    dumpSpecs,
    vega = "inline",
    columnWidth = DASHBOARD_COLUMN_WIDTH
} = {}) {
    // Read the config and its dataset files
    const config = JSON.parse(await fs.readFile(configFile, "utf8"));
    const read = await readDatasetFiles(config, path.dirname(configFile));

    // Prepare the plots from the files' rows and the caller's memory
    const { plots, problems } = await preparePlots(config, {
        memory,
        files: read.files,
        problems: read.problems,
        columnWidth,
    });

    // Render the page. Values are HTML-escaped unless marked `safe` in the
    // template (the plots' HTML and the scripts).
    const template = await fs.readFile(templateFile, "utf8");
    const environment = new nunjucks.Environment(null, { autoescape: true });
    const page = environment.renderString(template, {
        plots: plots.map((plot) => ({ ...plot, html: plotHtml(plot) })),
        scripts: await plotScripts({ vega }),
        columnWidth,
    });
    await fs.writeFile(outputHTML, page, "utf8");

    // Write the spec files, if asked for
    if (dumpSpecs !== undefined) {
        await fs.mkdir(dumpSpecs, { recursive: true });
        for (const file of specFileList(plots)) {
            const text = JSON.stringify(file.spec, null, 2) + "\n";
            await fs.writeFile(path.join(dumpSpecs, file.name), text, "utf8");
        }
    }

    return({ plots, problems });
}
