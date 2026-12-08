/**
 * Rendering of plot specs to static SVG, without a browser.
 *
 * The SVG is shown in a plot card until the interactive view replaces it, and
 * stays when JavaScript is off or the interactive view fails.
 */

import * as vega from "vega";
import * as vegaLite from "vega-lite";
import { isVegaSpec } from "./utils.js";

// Size used where a spec asks for its container's size: there is no container
// when rendering headlessly. The SVG has a viewBox, so CSS can scale it.
const DEFAULT_WIDTH = 600;
const DEFAULT_HEIGHT = 400;

/**
 * Render a plot spec to SVG.
 *
 * @param {Object} spec - Vega or Vega-Lite spec, with its data embedded.
 * @returns {Promise<string>} - SVG text, starting with "<svg".
 * @throws {Error} - if Vega or Vega-Lite can't render the spec.
 */
export async function renderSvg(spec) {
    // Work on a deep copy: Vega tags the data rows it reads, and container
    // sizes are replaced below
    const sized = structuredClone(spec);
    if (sized.width === "container") {
        sized.width = DEFAULT_WIDTH;
    }
    if (sized.height === "container") {
        sized.height = DEFAULT_HEIGHT;
    }

    // Compile Vega-Lite to Vega
    let vegaSpec = sized;
    if (!isVegaSpec(sized)) {
        vegaSpec = vegaLite.compile(sized).spec;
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
