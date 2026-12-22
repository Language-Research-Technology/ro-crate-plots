/**
 * @fileoverview The main entry point of ro-crate-plots. It runs in Node and
 * in the browser, so nothing imported here may use `fs`, Nunjucks or a
 * native canvas. Node-only parts are in `node.js` (`ro-crate-plots/node`).
 */

export { preparePlots } from "./lib/prepareplots.js";
export { plotHtml, plotScripts } from "./lib/plothtml.js";
export { specFileList } from "./lib/buildspecs.js";
export { validatePlotsConfig, plotLabel } from "./lib/validateconfig.js";
export {
    barPlotCount, barPlotPercent, boxPlot, histogramPlot, scatterPlot
} from "./lib/plots.js";
