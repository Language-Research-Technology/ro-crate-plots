/**
 * @fileoverview The HTML that shows prepared plots on a page.
 *
 * + `plotHtml(plot)` -- one plot: its static SVG, and its spec as JSON.
 * + `plotScripts()` -- once per page with plots: Vega, and a small client
 *   that swaps each static SVG for an interactive Vega view (tooltips,
 *   actions menu).
 *
 * The markup and the client that reads it are defined here together, so
 * they always agree; page-makers (ROCSS, the dashboard) only place the
 * strings. Where scripts don't run, the static SVGs stay.
 *
 * Runs in Node and in the browser.
 *
 * @author Anton Malko
 * @author Claude Opus 5.5 (Anthropic)
 */

import { version as vegaVersion } from "vega";
import { version as vegaLiteVersion } from "vega-lite";
import { version as vegaEmbedVersion } from "vega-embed";

// Where `plotScripts({ vega: "cdn" })` loads Vega from
const CDN = "https://cdn.jsdelivr.net/npm";

// Width of the strip vega-embed keeps on the right of a plot for its "..."
// menu (`.vega-embed.has-actions { padding-right: 38px }` in its stylesheet)
const MENU_WIDTH = 38;

/**
 * Width of the strip vega-embed will keep beside a plot for its menu,
 * following vega-embed's own rule: the strip is there unless `actions` is
 * false (an object of actions, even all off, still gets it), and only with
 * vega-embed's built-in stylesheet (`defaultStyle` unset or true)
 *
 * @param {Object} embedOptions - The plot's vega-embed options
 * @returns {number} Width in pixels: 38 or 0
 */
export function menuWidth(embedOptions) {
    if (embedOptions.actions === false) {
        return(0);
    }
    if (embedOptions.defaultStyle !== undefined && embedOptions.defaultStyle !== true) {
        return(0);
    }
    return(MENU_WIDTH);
}

// =============================================================================
//  THE CLIENT
// =============================================================================

/**
 * The browser code that makes the plots on a page interactive. It is
 * written into the page as source text by `plotScripts` (not called here).
 *
 * For each `.ro-crate-plot`, once it is visible (plots in a hidden view have
 * no size yet): read its JSON, hide the static SVG, and draw the interactive
 * view in its place and at its size, with Vega's usual text and mark sizes
 * (no scaling, so pointer positions stay right). Label layout can still
 * differ slightly, as the build can't measure text in the reader's fonts. If
 * the view fails, the static SVG is shown again. If Vega didn't load at all,
 * nothing changes.
 */
function plotsClient() {
    if (typeof vegaEmbed !== "function") {
        return;
    }

    function embedPlot(container) {
        const svg = container.querySelector(":scope > svg");
        const json = container.querySelector(':scope > script[type="application/json"]');
        const { spec, embedOptions, menuWidth } = JSON.parse(json.textContent);

        // The view takes the static plot's place and size, so nothing moves
        // when one replaces the other: as wide as the SVG was drawn (or the
        // container, if narrower) plus the strip vega-embed adds for its menu
        // (inside this box, as vega-embed's own style makes it border-box),
        // and as high as the SVG is shown
        const target = document.createElement("div");
        target.style.maxWidth = `${Number(svg.getAttribute("width")) + menuWidth}px`;
        target.style.height = `${svg.getBoundingClientRect().height}px`;
        svg.style.display = "none";
        container.appendChild(target);

        vegaEmbed(target, spec, { renderer: "svg", ...embedOptions })
            .then(function () {
                svg.remove();
            })
            .catch(function (error) {
                target.remove();
                svg.style.display = "";
                console.error("Interactive plot failed; keeping the static one:", error);
            });
    }

    // Embed each plot when it first becomes visible
    const observer = new IntersectionObserver(function (entries) {
        for (const entry of entries) {
            if (entry.isIntersecting) {
                observer.unobserve(entry.target);
                embedPlot(entry.target);
            }
        }
    });
    for (const container of document.querySelectorAll(".ro-crate-plot")) {
        observer.observe(container);
    }
}

// =============================================================================
//  PAGE HTML
// =============================================================================

/**
 * The HTML of one prepared plot: its static SVG (at its drawn size, shrunk
 * only to fit a narrower container), and its spec and embed options as JSON
 * for the client
 *
 * The page-maker places it in its own layout, with the plot's title and any
 * warnings. A plot with an error has no HTML: the page-maker shows the error
 * instead.
 *
 * @param {Object} plot - A plot from `preparePlots`
 * @returns {string} The plot's HTML, or "" if the plot has an error
 */
export function plotHtml(plot) {
    if (plot.error !== null) {
        return("");
    }

    // What the client needs: the spec, the embed options, and the width
    // vega-embed's menu will take beside the plot
    const forClient = {
        spec: plot.spec,
        embedOptions: plot.embedOptions,
        menuWidth: menuWidth(plot.embedOptions),
    };

    // The SVG keeps its drawn size, so its text and marks match the
    // interactive view's; it only shrinks (keeping its proportions) to fit a
    // narrower container, leaving room for the interactive view's menu
    const svg = plot.svg.replace(
        /^<svg /, `<svg style="max-width: calc(100% - ${forClient.menuWidth}px); height: auto" `);

    // "<" is written as \u003c, so the JSON can't contain "</script>", which
    // would end its script element early
    const json = JSON.stringify(forClient).replaceAll("<", "\\u003c");

    return('<div class="ro-crate-plot">' +
           svg +
           `<script type="application/json">${json}</script>` +
           "</div>");
}

/**
 * The scripts that make the plots on a page interactive: Vega, then the
 * client. Include them once, at the end of the body of each page with plots.
 *
 * @param {Object} [options]
 * @param {string} [options.vega="inline"] - Where Vega comes from:
 *   "inline" -- its code is in the page (about 880 KB), so plots are
 *   interactive offline and the page makes no third-party requests;
 *   "cdn" -- loaded from jsDelivr, at the exact versions that drew the static
 *   SVGs (offline, plots stay static)
 * @returns {Promise<string>} The script elements
 * @throws {Error} If `vega` is neither "inline" nor "cdn"
 */
export async function plotScripts({ vega = "inline" } = {}) {
    // Vega: inline, with its licences, or from the CDN
    let library;
    if (vega === "inline") {
        const { VEGA_LICENSES, VEGA_CODE } = await import("./vegascripts.js");
        library = `<script>\n${VEGA_LICENSES}${VEGA_CODE}\n</script>\n`;
    } else if (vega === "cdn") {
        const files = [
            `vega@${vegaVersion}/build/vega.min.js`,
            `vega-lite@${vegaLiteVersion}/build/vega-lite.min.js`,
            `vega-embed@${vegaEmbedVersion}/build/vega-embed.min.js`,
        ];
        library = files.map((file) => `<script src="${CDN}/${file}"></script>\n`).join("");
    } else {
        throw new Error(`unknown 'vega' option "${vega}" (available: inline, cdn)`);
    }

    // Then the client, run as soon as it loads
    return(library + `<script>\n(${plotsClient})();\n</script>\n`);
}
